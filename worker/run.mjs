// Cloud monitor. Runs on GitHub's servers on a schedule: fetch candles, run the engine, log signals, collect news, send alerts.
// usage: node worker/run.mjs <data dir>
import fs from 'node:fs'; import path from 'node:path';
import { aggregate, completed, run, context, emptyBars, sliceBars } from '../js/engine.js';
import { stateOf, regimes } from '../js/analytics.js';
import { marketStatus, nyDay, fmtDT, sessionStart } from '../js/time.js';
const DIR = process.argv[2] || 'data', NOW = Math.floor(Date.now() / 1000), F = f => path.join(DIR, f);
fs.mkdirSync(DIR, { recursive: true });
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(F(f), 'utf8')); } catch { return d; } };
const write = (f, d) => { const t = F(f) + '.tmp'; fs.writeFileSync(t, JSON.stringify(d)); fs.renameSync(t, F(f)); };
const cfg = JSON.parse(fs.readFileSync(new URL('../config.json', import.meta.url), 'utf8'));
const errors = [], sleep = ms => new Promise(r => setTimeout(r, ms));
const UA = { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36' };
async function get(u, type = 'json', tries = errors.length ? 1 : 2) {
  for (let k = 0; ; k++) try { const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(20000) }); if (!r.ok) throw Error('HTTP ' + r.status); return await r[type](); } catch (e) { if (k + 1 >= tries) throw Error(`${new URL(u).host}: ${e.message}`); await sleep(1000); }
}
async function yahoo(sym, q) {
  const j = await get(`https://query${1 + (Math.random() * 2 | 0)}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?includePrePost=false&${q}`), r = j.chart?.result?.[0]; if (!r) throw Error(sym + ': ' + (j.chart?.error?.description || 'empty'));
  const x = r.indicators.quote[0] || {}, b = emptyBars();
  (r.timestamp || []).forEach((t, i) => { if (x.open?.[i] == null || x.close[i] == null) return; b.t.push(t); b.o.push(x.open[i]); b.h.push(x.high[i]); b.l.push(x.low[i]); b.c.push(x.close[i]); b.v.push(x.volume[i] || 0); });
  return { b, meta: r.meta };
}
const merge = (a, b) => { const m = new Map(); for (const s of [a, b]) s.t.forEach((t, i) => m.set(t, i + (s === b ? 1e9 : 0))); const r = emptyBars(); for (const t of [...m.keys()].sort((x, y) => x - y)) { let i = m.get(t), s = a; if (i >= 1e9) { i -= 1e9; s = b; } for (const k of 'tohlcv') r[k].push(s[k][i]); } return r; };
const r2 = b => { for (const k of 'ohlc') b[k] = b[k].map(x => Math.round(x * 100) / 100); return b; };

// short ranges sometimes come back empty, so try the next one
async function yahooAny(sym, iv, ranges) { let e; for (const q of ranges) try { const r = await yahoo(sym, `interval=${iv}&range=${q}`); if (r.b.t.length) return r; } catch (x) { e = x; } throw e || Error(sym + ': no candles returned'); }
// drop the live tick row, the candle still forming, and anything stamped outside trading hours
function clean(b, len) { const r = emptyBars(); b.t.forEach((t, i) => { if (t % 60 === 0 && t + len <= NOW && marketStatus(t).open) for (const k of 'tohlcv') r[k].push(b[k][i]); }); return r2(r); }
const status = read('status.json', { started: NOW, runs: 0 }), prevOk = status.feedOk; status.runs++; status.lastRun = NOW;
// ───────── 1. NQ 1-minute candles, kept for good in one file per month
const months = () => fs.readdirSync(DIR).filter(f => /^nq1m-\d{4}-\d\d\.json$/.test(f)).sort();
let m1 = months().reduce((a, f) => merge(a, read(f, emptyBars())), emptyBars()), feed = null; const had = m1.t.length;
try {
  const r = await yahooAny(cfg.symbol, '1m', ['8d', '7d', '5d', '1d']); feed = r.meta; m1 = merge(m1, clean(r.b, 60));
  const g = {}; m1.t.forEach((t, i) => { const k = nyDay(t).slice(0, 7); (g[k] ||= emptyBars()); for (const x of 'tohlcv') g[k][x].push(m1[x][i]); }); for (const [k, b] of Object.entries(g)) write(`nq1m-${k}.json`, b);
  write('index.json', { months: Object.keys(g).sort(), symbol: cfg.symbol });
} catch (e) { errors.push('NQ candles: ' + e.message); }
// longer, coarser history for warm-up, charts and extended tests
for (const [f, iv, len, rg, max] of [['nq5m.json', '5m', 300, ['60d', '1mo'], 60000], ['nq60m.json', '1h', 3600, ['730d', '1y'], 20000]]) { const old = read(f, emptyBars()); if (old.t.length && NOW - old.t.at(-1) < 6 * 3600) continue; try { const b = merge(old, clean((await yahooAny(cfg.symbol, iv, rg)).b, len)); for (const k of 'tohlcv') b[k] = b[k].slice(-max); write(f, b); } catch (e) { errors.push(`NQ ${iv} history: ` + e.message); } }
const last = m1.t.at(-1) || 0, mk = marketStatus(NOW);
Object.assign(status, { lastBar: last, bars: m1.t.length, first: m1.t[0], delayMin: cfg.delayMinutes, contract: feed?.shortName || feed?.symbol || status.contract, price: m1.c.at(-1), marketOpen: mk.open });
status.feedOk = !errors.length && (!mk.open || NOW - last < 45 * 60);
// gaps of 3+ minutes inside market hours over the last 5 days
status.gaps = []; for (let i = 1; i < m1.t.length; i++) if (m1.t[i] > NOW - 5 * 86400 && m1.t[i] - m1.t[i - 1] > 180 && marketStatus(m1.t[i - 1] + 120).open) status.gaps.push([m1.t[i - 1], m1.t[i]]); status.gaps = status.gaps.slice(-30);

// ───────── 2. other markets
const SY = cfg.watch, mkt = read('markets.json', { s: {} });
let down = errors.length ? 2 : 0; // stop early when the data host is unreachable, so an outage can't use up the whole run
for (const [k, y] of Object.entries(SY)) if (down > 2) { errors.push('Other markets: skipped, data host not responding'); break; } else try {
  const old = mkt.s[k] || {}; if (!old.d || NOW - (old.dAt || 0) > 4 * 3600) { const r = await yahoo(y, 'interval=1d&range=2y'); old.d = { t: r.b.t, o: r.b.o.map(x => +x.toFixed(2)), h: r.b.h.map(x => +x.toFixed(2)), l: r.b.l.map(x => +x.toFixed(2)), c: r.b.c.map(x => +x.toFixed(2)), v: r.b.v }; old.dAt = NOW; }
  const r = await yahooAny(y, '15m', ['5d', '1mo', '60d']), z = -420; old.i = { t: r.b.t.slice(z), c: r.b.c.slice(z).map(x => +x.toFixed(3)) }; old.px = r.meta.regularMarketPrice; old.at = r.meta.regularMarketTime; old.pc = r.meta.chartPreviousClose; old.ex = r.meta.exchangeName; old.delay = r.meta.exchangeDataDelayedBy ?? null; mkt.s[k] = old; down = 0; await sleep(120);
} catch (e) { down++; errors.push(k + ': ' + e.message); }
mkt.at = NOW; write('markets.json', mkt);

// ───────── 3. economic calendar and headlines
const cal = read('calendar.json', { ev: [] });
try { const j = await get('https://nfs.faireconomy.media/ff_calendar_thisweek.json', 'json', 1); const ev = new Map(cal.ev.map(x => [x.t + x.title, x])); for (const x of j) if (x.country === 'USD') { const t = Date.parse(x.date) / 1000; ev.set(t + x.title, { ...ev.get(t + x.title), t, title: x.title, impact: x.impact, forecast: x.forecast, previous: x.previous, ...(x.actual ? { actual: x.actual } : {}) }); } cal.ev = [...ev.values()].sort((a, b) => a.t - b.t).slice(-600); cal.at = NOW; } catch (e) { if (!cal.at || NOW - cal.at > 86400) errors.push('Calendar: ' + e.message); }
for (const x of cal.ev) if (x.t < NOW - 3600 && !x.move && x.impact !== 'Low' && m1.t.length) { const i = m1.t.findIndex(t => t >= x.t); if (i > 0 && m1.t[i] - x.t < 300) { const c = m1.c[i - 1], at = n => m1.c[Math.min(i + n - 1, m1.c.length - 1)] - c; x.move = { m5: +at(5).toFixed(2), m15: +at(15).toFixed(2), m60: +at(60).toFixed(2) }; } }
write('calendar.json', cal);
const news = read('news.json', { it: [] }), un = s => s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, '').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim();
for (const [src, u] of Object.entries(cfg.news)) try { const x = await get(u, 'text', 2); for (const m of x.matchAll(/<item[\s>]([\s\S]*?)<\/item>/g)) { const f = n => un((m[1].match(new RegExp(`<${n}[^>]*>([\\s\\S]*?)</${n}>`)) || [])[1] || ''), t = Date.parse(f('pubDate')) / 1000, url = f('link'); if (t && /^https?:/.test(url) && !news.it.some(y => y.url === url)) news.it.push({ t, title: f('title'), url, src }); } } catch (e) { errors.push(`News (${src}): ` + e.message); }
news.it = news.it.filter(x => x.t > NOW - 14 * 86400).sort((a, b) => b.t - a.t).slice(0, 300); news.at = NOW; write('news.json', news);

// ───────── 4. engine: log every signal once, with the moment it was first seen
const log = read('signals.json', { s: [] }), key = x => `${x.tf}|${x.fade ? 'F' : 'C'}|${x.et}|${x.dir}`, seen = new Map(log.s.map(x => [key(x), x])), fresh = [], closed = [], states = {};
const h5 = read('nq5m.json', emptyBars()), cut = h5.t.findIndex(t => t >= sessionStart(m1.t[0] || 0)), mix = cut > 0 ? merge(sliceBars(h5, 0, cut), m1) : m1, warmFrom = (m1.t[0] || 0) + 15 * 420;
if (m1.t.length > 500) for (const tf of cfg.timeframes) for (const mode of ['fade', 'cont']) {
  const set = { ...cfg.strategy, fadeOn: mode === 'fade', contOn: mode === 'cont' }, b = completed(aggregate(+tf % 5 ? m1 : mix, tf), tf, last + 60), sg = completed(aggregate(m1, '7'), '7', last + 60), r = run(b, { ...context(m1, set, aggregate(mix, 'D')), sig: sg, from: warmFrom }, set), R = regimes(b).label;
  (states[tf] ||= {})[mode] = stateOf(mode === 'fade' ? r.vFade : r.vCont); if (mode === 'fade') { const g = r.series.gMid; states[tf].gauss = Math.sign(g.at(-1) - g.at(-2)); states[tf].regime = R.at(-1); states[tf].vr = r.series.cAtr.at(-1) / (r.series.cAtr.slice(-100).reduce((a, x) => a + (x || 0), 0) / 100); }
  for (const x of r.trades) {
    const s = { tf, fade: x.fade, dir: x.dir, et: x.et, entry: x.entry, stop: +x.stop.toFixed(2), tp: +x.tp.toFixed(2), reg: R[x.ei], sess: x.sess, ...(x.open ? { open: true, pk: +x.pk.toFixed(2) } : { xt: x.xt, exit: +x.exit.toFixed(2), real: +x.real.toFixed(3), pk: +x.pk.toFixed(2), flat: x.flat, why: x.why }) };
    const old = seen.get(key(s)), barEnd = x.et + +tf * 60;
    if (!old) { s.seen = NOW; s.src = status.liveSince && barEnd > status.liveSince ? (NOW - barEnd < 45 * 60 ? 'live' : 'forward') : 'backtest'; log.s.push(s); seen.set(key(s), s); if (s.src === 'live') fresh.push(s); }
    else { if (old.open && !s.open && old.src === 'live') closed.push(s); const keep = { seen: old.seen, src: old.src }; for (const k of Object.keys(old)) delete old[k]; Object.assign(old, s, keep); }
  }
}
if (!status.liveSince && m1.t.length > 500) status.liveSince = NOW;
log.s.sort((a, b) => a.et - b.et); write('signals.json', log);

// ───────── 5. alerts, each sent once
const A = read('alerts.json', { sent: [] }), on = cfg.alerts, out = [], push = (id, type, text) => { if (!A.sent.some(x => x.id === id)) out.push({ id, type, text, t: NOW }); };
const nm = s => `${s.fade ? 'Fade' : 'Continuation'} ${s.dir > 0 ? 'LONG' : 'SHORT'} · NQ ${s.tf}m`;
for (const s of fresh) if (on.timeframes.includes(s.tf) && on[`${s.fade ? 'fade' : 'cont'}${s.dir > 0 ? 'Long' : 'Short'}`]) push('in' + key(s), 'signal', `${nm(s)}\nEntry ${s.entry} | Stop ${s.stop} | TP1 ${s.tp}\n${fmtDT(s.et)} (data delayed about ${cfg.delayMinutes} min)`);
for (const s of closed) if (on.timeframes.includes(s.tf)) { if (on.stopHit && s.why === 'Stop') push('out' + key(s), 'stop', `${nm(s)} stopped at ${s.exit} (${s.real}R)`); else if (on.exit) push('out' + key(s), 'exit', `${nm(s)} closed at ${s.exit} (${s.real}R, ${s.why})`); }
if (on.tp1) for (const s of log.s) if (s.src === 'live' && s.pk >= 2 && on.timeframes.includes(s.tf) && (s.open || s.xt > NOW - 7200)) push('tp' + key(s), 'tp', `${nm(s)} reached TP1 (${s.tp})`);
if (on.news) for (const x of cal.ev) if (x.impact === 'High' && x.t > NOW && x.t - NOW < on.newsMinutes * 60) push('nw' + x.t + x.title, 'news', `${x.title} at ${fmtDT(x.t)}. Forecast ${x.forecast || 'n/a'}, previous ${x.previous || 'n/a'}`);
if (on.gaussian && status.states) for (const tf of on.timeframes) { const a = status.states[tf]?.gauss, b = states[tf]?.gauss; if (a && b && a !== b) push(`gc${tf}${last}`, 'gaussian', `Gaussian Channel turned ${b > 0 ? 'up' : 'down'} on NQ ${tf}m`); }
if (on.volatility) for (const tf of on.timeframes) if (states[tf]?.vr > 2) push(`vx${tf}${Math.floor(NOW / 7200)}`, 'volatility', `Volatility spike on NQ ${tf}m: ATR is ${states[tf].vr.toFixed(1)}x its average`);
if (on.feed && prevOk && !status.feedOk) push('fd' + NOW, 'feed', `NQ data stopped updating. Last candle ${fmtDT(last)}`);
for (const p of on.price || []) if (m1.t.length > 15) { const a = Math.min(...m1.l.slice(-15)), z = Math.max(...m1.h.slice(-15)); if (a <= p && z >= p) push(`px${p}${nyDay(NOW)}`, 'price', `NQ touched ${p}`); }
const d = new Date((NOW) * 1000), hr = +new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(d), [q0, q1] = on.quietHours || [0, 0], quiet = q0 < q1 ? hr >= q0 && hr < q1 : q0 > q1 ? hr >= q0 || hr < q1 : false;
const E = process.env, ch = [['Discord', E.DISCORD_WEBHOOK, t => fetch(E.DISCORD_WEBHOOK, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: t, allowed_mentions: { parse: [] } }) })], ['Telegram', E.TELEGRAM_TOKEN && E.TELEGRAM_CHAT, t => fetch(`https://api.telegram.org/bot${E.TELEGRAM_TOKEN}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: E.TELEGRAM_CHAT, text: t }) })], ['ntfy', E.NTFY_TOPIC, t => fetch('https://ntfy.sh/' + encodeURIComponent(E.NTFY_TOPIC), { method: 'POST', body: t, headers: { title: 'NQ Terminal', ...(E.NTFY_EMAIL ? { email: E.NTFY_EMAIL } : {}) } })]].filter(x => x[1]);
status.channels = ch.map(x => x[0]);
for (const a of out) { a.via = []; if (!quiet) for (const [n, , f] of ch) try { const r = await f(a.text); if (r.ok) a.via.push(n); else errors.push(`${n}: HTTP ${r.status}`); } catch { errors.push(n + ': not delivered'); } else a.quiet = true; A.sent.push(a); }
A.sent = A.sent.slice(-500); write('alerts.json', A);
Object.assign(status, { states, errors, tookSec: Math.round(Date.now() / 1000 - NOW), signals: log.s.length }); status.history = [...(status.history || []), [NOW, last, errors.length]].slice(-300); write('status.json', status);
console.log(JSON.stringify({ bars: m1.t.length, added: m1.t.length - had, first: status.first && fmtDT(status.first), last: last && fmtDT(last), signals: log.s.length, fresh: fresh.length, alerts: out.length, ev: cal.ev.length, news: news.it.length, errors }, null, 1));
if (!m1.t.length) process.exit(1);
