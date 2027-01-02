// Live page: reads exchange prices, works out a chance for every market once a second, and explains it.
import { chance, kindOf, spread, timetable, variances } from './model.js';
import { nyDate, pad, WD, fmtDate } from '../js/time.js';
const $ = id => document.getElementById(id), esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const usd = (x, d = 0) => '$' + Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }), mem = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('btc:' + k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('btc:' + k, JSON.stringify(v)); } catch { } } };
const pc = p => p < .005 ? '<1%' : p > .995 ? '>99%' : Math.round(p * 100) + '%', clock = t => { const d = nyDate(t), h = d.getUTCHours(); return `${h % 12 || 12}:${pad(d.getUTCMinutes())} ${h < 12 ? 'AM' : 'PM'}`; }, when = t => { const n = now(); return fmtDate(t) === fmtDate(n) && t - n < 86400 ? clock(t) + ' ET' : `${t - n < 6 * 86400 ? WD[nyDate(t).getUTCDay()] + ', ' : ''}${fmtDate(t)}, ${clock(t)} ET`; };
const left = s => s <= 0 ? 'Closing' : s < 3600 ? `${s / 60 | 0}:${pad(Math.floor(s % 60))}` : s < 86400 ? `${s / 3600 | 0}h ${pad(s % 3600 / 60 | 0)}m` : `${s / 86400 | 0}d ${s % 86400 / 3600 | 0}h`, words = m => m < 1 ? `${Math.max(1, Math.round(m * 60))} seconds` : m < 90 ? `${Math.round(m)} minute${Math.round(m) === 1 ? '' : 's'}` : m < 2880 ? `${Math.round(m / 60)} hours` : `${Math.round(m / 1440)} days`;
let skew = 0; const now = () => Date.now() / 1000 + skew; // corrected to the exchange's clock

// ───────── prices: middle of the best bid and ask on three exchanges; the site uses the median
const feeds = { Coinbase: null, Kraken: null, Gemini: null }, tickS = []; let bars = [], iv = 0, ivAt = 0, saved = null, savedErr = '';
const put = (k, b, a) => { b = +b; a = +a; if (b > 0 && a >= b && a / b < 1.01) feeds[k] = { p: (a + b) / 2, at: Date.now() }; };
function socket(url, sub, on) { let w, wait = 1000; const go = () => { w = new WebSocket(url); w.onopen = () => { wait = 1000; w.send(JSON.stringify(sub)); }; w.onmessage = e => { try { on(JSON.parse(e.data)); } catch { } }; w.onclose = () => setTimeout(go, wait = Math.min(wait * 2, 30000)); w.onerror = () => w.close(); }; go(); }
socket('wss://ws-feed.exchange.coinbase.com', { type: 'subscribe', product_ids: ['BTC-USD'], channels: ['ticker', 'heartbeat'] }, m => { if (m.type === 'ticker') { put('Coinbase', m.best_bid, m.best_ask); const d = Date.parse(m.time) / 1000 - Date.now() / 1000; if (Math.abs(d - skew) > 1.5) skew = d; } else if (m.type === 'heartbeat' && feeds.Coinbase) feeds.Coinbase.at = Date.now(); });
socket('wss://ws.kraken.com/v2', { method: 'subscribe', params: { channel: 'ticker', symbol: ['BTC/USD'], event_trigger: 'bbo' } }, m => { if (m.channel === 'ticker') put('Kraken', m.data[0].bid, m.data[0].ask); else if (m.channel === 'heartbeat' && feeds.Kraken) feeds.Kraken.at = Date.now(); });
const J = async u => { const r = await fetch(u, { cache: 'no-store', signal: AbortSignal.timeout(12000) }); if (!r.ok) throw Error(r.status); return r.json(); };
const every = (ms, f) => { const go = async () => { try { await f(); } catch { } setTimeout(go, ms); }; go(); };
every(4000, async () => { const g = await J('https://api.gemini.com/v1/pubticker/btcusd'); put('Gemini', g.bid, g.ask); });
every(300000, async () => { const t = Date.now(), d = (await J(`https://www.deribit.com/api/v2/public/get_volatility_index_data?currency=BTC&start_timestamp=${t - 6 * 36e5}&end_timestamp=${t}&resolution=3600`)).result.data; if (d.length) { iv = d.at(-1)[4] / 100; ivAt = t; } });
every(600000, async () => { try { saved = await J('https://raw.githubusercontent.com/DannyL612/d/data/btc.json'); savedErr = ''; } catch (e) { savedErr = 'The saved market list could not be loaded.'; throw e; } });
// 1-minute candles: two days at the start, then the newest every 20 seconds
const CB = 'https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=60', iso = t => new Date(t * 1000).toISOString(); let loaded = false;
function addBars(a) { const m = new Map(bars.map(b => [b[0], b])); a.forEach(c => m.set(c[0], [c[0], c[3], c[2], c[1], c[4]])); const k = [...m.keys()].sort((x, y) => x - y), out = []; let p; for (let t = Math.max(k[0], k.at(-1) - 3000 * 60); t <= k.at(-1); t += 60) { const b = m.get(t) || (p != null && [t, p, p, p, p]); if (b) { out.push(b); p = b[4]; } } bars = out; } // [time, open, high, low, close]
every(20000, async () => { if (!loaded) { const e = Math.floor(now() / 60) * 60; for (let k = 0; k < 10; k++) { const a = e - k * 18000; for (let tries = 0; ; tries++) try { addBars(await J(`${CB}&start=${iso(a - 18000)}&end=${iso(a)}`)); break; } catch (x) { if (tries > 3) throw x; await new Promise(r => setTimeout(r, 1200)); } } loaded = true; } else addBars(await J(CB)); });
const live = () => Object.entries(feeds).filter(([, f]) => f && Date.now() - f.at < 20000), spot = () => { const a = live().map(x => x[1].p).sort((x, y) => x - y); return a.length ? a.length % 2 ? a[a.length >> 1] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2 : NaN; };
const mean = (a, b) => { const x = tickS.filter(s => s[0] >= a && s[0] < b); return x.length ? { v: x.reduce((s, y) => s + y[1], 0) / x.length, n: x.length } : null; };

// ───────── markets
const typed = mem.get('targets', {}); let hist = { key: '' }, pick = mem.get('pick', 'm15'), sel = {}, view = mem.get('view', 'above'), full = false;
function target(ev) { // opening average of the last 60 seconds before the window, as Kalshi sets it
  if (typed[ev.id + ev.open]) return { K: typed[ev.id + ev.open], extra: 0, src: 'typed' };
  const s = mean(ev.open - 60, ev.open); if (s?.n > 45) return { K: s.v, extra: 4e-5, src: 'live' };
  const b = bars.find(x => x[0] === ev.open - 60); return b ? { K: (b[1] + b[4]) / 2, extra: 1.5e-4, src: 'candle' } : null;
}
function events() {
  const t = now(), S = spot(), out = [];
  for (const e of timetable(t)) {
    if (!e.step) { const g = target(e); out.push({ ...e, title: `Will Bitcoin be up at ${clock(e.close)}?`, live: 1, extra: g?.extra, src: g?.src, rows: g ? [{ id: 'up', label: `At or above ${usd(g.K, 2)}`, k: { type: 'point', up: true, K: g.K } }] : [] }); continue; }
    const mid = Math.round(S / e.step) * e.step, rows = [], rng = [], N = 14; for (let i = N; i >= -N; i--) { const K = mid + i * e.step; rows.push({ id: 'a' + K, label: usd(K) + ' or above', K, k: { type: 'point', up: true, K } }); rng.push({ id: 'r' + K, label: `${usd(K)} to ${usd(K + e.step - 1)}`, K, k: { type: 'range', lo: K, hi: K + e.step } }); }
    out.push({ ...e, title: `Where will Bitcoin be at ${when(e.close).replace(' ET', '')}?`, live: 1, rows, rng });
    if (e.id === 'h') { const o = bars.find(b => b[0] === e.open)?.[1]; if (o) { const r = []; for (let i = 7; i >= 1; i--) r.push(Math.floor(o / 100) * 100 + i * 100); const hi = r.map(K => ({ id: 'u' + K, label: 'Goes above ' + usd(K), K, k: { type: 'touch', up: true, K } })), lo = r.map((_, i) => Math.ceil(o / 100) * 100 - (i + 1) * 100).map(K => ({ id: 'l' + K, label: 'Goes below ' + usd(K), K, k: { type: 'touch', up: false, K } })); out.push({ id: 'hl', series: 'KXBTCMAXH', name: 'Hour high and low', title: `How far will Bitcoin reach before ${clock(e.close)}?`, open: e.open, close: e.close, live: 1, rows: [...hi, ...lo] }); } }
  }
  for (const e of saved?.events || []) {
    if (/^KXBTC(MAXH|MINH)$/.test(e.series)) continue; const rows = []; let un = 0;
    for (const m of e.m) { if (m.close <= t) continue; const k = kindOf(e.series, m); if (!k) { un++; continue; } rows.push({ id: m.id, label: k.type === 'first' ? `Hits ${usd(k.hit)} first` : m.sub.replace(/\.00\b/g, ''), K: k.K ?? k.lo, k, close: m.close }); }
    if (rows.length) { const d = new Set(rows.map(r => r.close)).size > 1; if (!d) rows.sort((a, b) => (b.K ?? 0) - (a.K ?? 0)); out.push({ id: e.id, series: e.series, name: e.title, title: e.title, open: e.m[0].open, close: rows[0].close, rows, dated: d }); } else if (un) out.push({ id: e.id, series: e.series, title: e.title, none: 1, rows: [] });
  }
  return out;
}
const WHYNOT = { KXSATOSHIBTCYEAR: 'Depends on one person moving coins.', KXBTCHALF: 'Depends on block timing, not price.', KXMSTRSELL: 'A company decision.' };
const env = (ev, r, o = {}) => { const t = now(), c = r?.close || ev.close, T = Math.max(0, (c - t) / 60), v = o.v || vol; return { S: spot(), T, vm: v.mix, iv, extra: ev.extra, known: T < 1 ? mean(c - 60, t)?.v ?? spot() : undefined, ...o.e }; };
// a level already touched since the market opened counts as done (only what our 2 days of candles can show)
const touched = (ev, r) => r.k.type === 'touch' && bars.some(b => b[0] >= ev.open && (r.k.up ? b[2] > r.k.K : b[3] < r.k.K));
const P = (ev, r, o) => touched(ev, r) ? 1 : chance(r.k, env(ev, r, o));
let vol = null;

// ───────── past chances, replayed from candles so the line is there as soon as the page opens
function history(ev, r) {
  const key = ev.id + ev.open + r.id + (r.k.K ?? '') + bars.at(-1)[0] + !!iv; if (hist.key === key) return hist.v; const c = bars.map(b => b[4]), from = Math.max(ev.open, bars[1441]?.[0] ?? 1e12, now() - 86400), v = [], i0 = bars.findIndex(b => b[0] >= from), step = Math.max(1, Math.ceil((bars.length - i0) / 120)), close = r.close || ev.close; let hit = false;
  for (let i = i0; i > 0 && i < bars.length; i++) { const t = bars[i][0]; if (r.k.type === 'touch' && i > i0 && (r.k.up ? bars[i - 1][2] > r.k.K : bars[i - 1][3] < r.k.K)) hit = true; if ((i - i0) % step) continue; v.push([t, hit ? 1 : chance(r.k, { S: c[i - 1], T: (close - t) / 60, vm: variances(c, i).mix, iv, extra: ev.extra })]); }
  hist = { key, v }; return v;
}
function chart(pts, { lo, hi, ref, refLabel, color, fmt, t0, t1 }) {
  const W = 400, H = 150, X = t => (t - t0) / (t1 - t0 || 1) * W, Y = v => H - 6 - (v - lo) / (hi - lo || 1) * (H - 12); if (!pts.length) return '<p class="mu">Filling in as it happens.</p>';
  const d = pts.map((p, i) => (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join(''), e = pts.at(-1);
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="${W}" y1="${Y(ref)}" y2="${Y(ref)}" stroke="#6A7079" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/><path d="${d}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/><line x1="${X(e[0])}" x2="${X(e[0])}" y1="${Y(e[1])}" y2="${Y(e[1])}" stroke="${color}" stroke-width="8" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
}

// ───────── reasons: each one is a number worked out now, and where possible what the chance would be without it
function reasons(ev, r, p) {
  const e = env(ev, r), k = r.k, S = e.S, T = e.T, out = [], add = (t, side, x) => out.push(`<li><b>${t}<span>${side}</span></b><p>${x}</p></li>`), sd = spread(T, e.vm, e.iv, k.type === 'point' || k.type === 'range', 0) * S, alt = o => pc(P(ev, r, o)), rate = Math.sqrt(vol.m30 / vol.d1);
  if (touched(ev, r)) { add('Already happened', '100%', `Coinbase candles show the price went ${k.up ? 'above' : 'below'} ${usd(k.K)} since this market opened. Kalshi uses its own index, so check there if it was close.`); return out.join(''); }
  if (k.type === 'point') { const d = S - k.K, ok = (d >= 0) === k.up; add('Price against the target', `${d >= 0 ? '+' : '−'}${usd(d)}`, `Bitcoin is ${usd(d)} ${d >= 0 ? 'above' : 'below'} ${usd(k.K, k.K % 1 ? 2 : 0)}. A normal move in the time left is about ${usd(sd)} either way, so that gap is ${Math.abs(d / sd) < .15 ? 'almost nothing' : Math.abs(d / sd) < .7 ? 'small enough to be wiped out easily' : Math.abs(d / sd) < 1.6 ? 'a real lead, but one ordinary swing can undo it' : 'bigger than most swings'} (${Math.abs(d / sd).toFixed(1)} normal moves). It counts ${ok ? 'for' : 'against'} this happening.`); }
  if (k.type === 'range') { const a = k.lo ?? -Infinity, b = k.hi ?? Infinity, inn = S >= a && S < b; add('Price against the range', inn ? 'inside' : S < a ? `${usd(a - S)} under` : `${usd(S - b)} over`, `${inn ? `Bitcoin is inside now, ${usd(S - a)} from the bottom and ${usd(b - S)} from the top.` : `Bitcoin has to move ${usd(S < a ? a - S : S - b)} to get in, and then stop there.`} A normal move in the time left is about ${usd(sd)}, ${sd > (b - a) * 1.2 ? 'wider than the whole range, so it is more likely to end somewhere else' : 'which fits within the range'}.`); }
  if (k.type === 'touch') add('Distance to go', usd(k.K - S), `Bitcoin needs to ${k.up ? 'rise' : 'fall'} ${(Math.abs(k.K / S - 1) * 100).toFixed(1)}% to reach ${usd(k.K)}. A normal move by the deadline is about ${usd(sd)}. It only has to get there once, which makes this roughly twice as likely as finishing there.`);
  if (k.type === 'first') add('Which level is closer', `${usd(k.hit - S)} vs ${usd(k.other - S)}`, `${usd(k.hit)} is ${usd(k.hit - S)} away and ${usd(k.other)} is ${usd(k.other - S)} away. With no lean either way, the closer level usually comes first. Time running out with neither hit counts as No.`);
  if (k.type !== 'first' && T > .2) { const q = P(ev, r, { e: { T: T / 3, known: T / 3 < 1 ? S : undefined } }); add('Time left', words(T), `If the price stays where it is, this ${Math.abs(q - p) < .01 ? `stays near ${pc(q)}` : `${q > p ? 'climbs' : 'drops'} to about ${pc(q)}`} with ${words(T / 3)} left. Less time means fewer chances for things to change.`); }
  add('How fast it is moving', rate > 1.25 ? 'faster than usual' : rate < .8 ? 'calmer than usual' : 'about normal', `In the last 30 minutes Bitcoin moved about ${usd(Math.sqrt(vol.m30) * S)} a minute, against ${usd(Math.sqrt(vol.d1) * S)} over the last day. ${T < 1440 ? `If it moved at the full-day pace, this would read ${alt({ v: { ...vol, mix: vol.d1 } })}; at the last 30 minutes' pace, ${alt({ v: { ...vol, mix: vol.m30 } })}.` : 'Over this long a wait, the current pace matters much less.'}`);
  if (T > 360 && iv) add('What options traders expect', `${Math.round(iv * 100)}% a year`, `Options on Deribit price in swings of about ${usd(iv / Math.sqrt(365) * S)} a day. For ${words(T)}, that makes up ${Math.round(T / (T + 4320) * 100)}% of the movement estimate; recent trading makes up the rest.`);
  const c = bars.length > 20 ? S - bars.at(-16)[4] : 0; if (T < 1440) add('Recent direction', `${c >= 0 ? '+' : '−'}${usd(c)} in 15 min`, 'Shown, but not counted. Over 45 days of prices, betting that the last move would continue was right only 47% to 50% of the time.');
  if (k.type === 'point' || k.type === 'range') add('How it settles', '60-second average', T < 1 ? `The final minute is being averaged now. About ${Math.round((1 - T) * 60)} of the 60 seconds are in, at ${usd(e.known, 2)}, so late jumps count for less and less.` : 'Kalshi uses the average of the last 60 seconds, not the final price, so one last-second spike matters less than it looks.');
  if (/EVENT/.test(ev.series)) add('Scheduled news', ev.title.split('·')[1]?.trim() || '', 'This is timed around a scheduled release, which can move the price more than usual. The estimate does not add anything for that, so the far-away levels may be a little more likely than shown.');
  if (k.type === 'point' && T > .5) { const f = q => { let a = S * .5, b = S * 1.5; for (let i = 0; i < 50; i++) { const m = (a + b) / 2; (chance({ ...k, up: true }, { ...e, S: m, known: undefined, T: Math.max(1, T) }) < q) ? a = m : b = m; } return a; }; add('What would change this', '', `Right now, 80% for “above” would take a price near ${usd(f(.8))}, and 20% a price near ${usd(f(.2))}.`); }
  return out.join('');
}
const verdict = (p, r) => { const q = Math.max(p, 1 - p), yes = p >= .5; return q < .55 ? 'Close to a coin flip. There is no real edge either way.' : q < .7 ? `Leans ${yes ? 'yes' : 'no'}, but it would still be wrong about ${Math.round((1 - q) * 10)} times in 10.` : q < .9 ? `Likely ${yes ? 'yes' : 'no'}. Expect it to be wrong about 1 time in ${Math.round(1 / (1 - q))}.` : `Very likely ${yes ? 'yes' : 'no'}${q < .99 ? `, though 1 time in ${Math.round(1 / (1 - q))} it won't be` : ''}.`; };

// ───────── drawing
const set = (id, html) => { const e = $(id); if (e._h !== html) { const f = e.contains(document.activeElement) && document.activeElement.dataset.k; e.innerHTML = e._h = html; if (f) e.querySelector(`[data-k="${CSS.escape(f)}"]`)?.focus({ preventScroll: true }); } };
function best(ev) { if (!ev.rows.length) return ''; if (ev.rows.length === 1) return pc(P(ev, ev.rows[0])); return ''; }
function draw() {
  const S = spot(), L = live(), t = now(); if (S) { tickS.push([t, S]); while (tickS[0][0] < t - 1000) tickS.shift(); }
  set('feeds', Object.entries(feeds).map(([k, f]) => { const ok = f && Date.now() - f.at < 20000; return `<span class="${ok ? '' : 'off'}">${k} ${ok ? usd(f.p, 2) : 'no data'}</span>`; }).join(''));
  const d = bars.length > 1440 ? S - bars.at(-1441)[4] : 0; set('px', S ? `${usd(S, 2)}<small class="${d >= 0 ? 'y' : 'n'}">${d >= 0 ? '+' : '−'}${usd(d)} in 24 hours</small>` : 'No live price');
  const warn = []; if (!S && t) warn.push('No exchange is sending prices right now, so chances are paused instead of showing old ones.'); if (savedErr) warn.push(savedErr + ' Timed markets still work.'); else if (saved && t - saved.listAt > 36 * 3600) warn.push(`The monthly, yearly and event market list was last updated ${words((t - saved.listAt) / 60)} ago, so newer markets may be missing.`); set('alert', warn.join(' '));
  const stale = bars.length && t - bars.at(-1)[0] > 300; if (!S || bars.length < 1500 || stale) { if (!loaded || stale) set('ans', `<p class="mu">${stale ? 'Minute-by-minute prices have stopped updating. Reconnecting…' : 'Loading the last two days of prices…'}</p>`); if (!S || stale) { ['charts', 'ladder', 'why', 'list'].forEach(x => set(x, '')); if (!S) set('ans', ''); } return; }
  const c = bars.map(b => b[4]); vol = variances(c);
  const E = events(), ev = E.find(x => x.id === pick && !x.none) || E[1], rated = E.filter(x => !x.none), none = E.filter(x => x.none);
  const item = e => `<button data-k="ev:${esc(e.id)}" aria-current="${e === ev}"><b>${esc(e.name)}</b><span>${best(e)}</span><small>${e.dated ? 'Several deadlines' : e.live && e.close - t < 86400 ? `${left(e.close - t)} left` : 'Ends ' + when(e.close).replace(/, 11:59 PM ET|, 12:00 AM ET/, '')}</small></button>`;
  const rest = none.map(e => `<p>${esc(e.title)}<small>${WHYNOT[e.series] || (/DIFF/.test(e.series) ? 'Depends on mining power, not price.' : 'Not decided by price alone.')}</small></p>`).join('');
  set('list', `<h3>Live now</h3>${rated.filter(x => x.live).map(item).join('')}<h3>Longer and event markets</h3>${rated.filter(x => !x.live).map(item).join('') || '<small style="padding:0 18px">Loading…</small>'}${none.length ? `<details ${$('list').querySelector('details')?.open ? 'open' : ''}><summary>No percentage given (${none.length})</summary>${rest}</details>` : ''}`);
  const range = ev.rng && view === 'range', rows = range ? ev.rng : ev.rows, ps = new Map(rows.map(r => [r, P(ev, r)]));
  const r = rows.find(x => x.id === sel[ev.id]) || (range ? rows.reduce((a, b) => ps.get(b) > ps.get(a) ? b : a) : rows.reduce((a, b) => Math.abs((b.K ?? 0) - S) < Math.abs((a.K ?? 0) - S) ? b : a, rows[0]));
  const close = r?.close || ev.close;
  set('head', `<div><h2>${esc(ev.title)}</h2><small>${ev.live ? `${clock(ev.open)} to ${when(close)}` : 'Ends ' + when(close)} · <a href="https://kalshi.com/markets/${ev.series.toLowerCase()}" target="_blank" rel="noopener">Open on Kalshi</a></small></div><div class="clock">${left(close - t)}<small>left</small></div>`);
  const small = ev.id === 'm5' || ev.id === 'm15'; $('tform').hidden = !small; $('tclr').hidden = ev.src !== 'typed'; $('tform').dataset.id = ev.id + ev.open;
  if (!r) { set('ans', '<p class="mu">Waiting for the opening price of this window.</p>'); ['charts', 'ladder', 'why'].forEach(x => set(x, '')); return; }
  const p = ps.get(r), word = small ? ['Up', 'Down'] : ['Yes', 'No'];
  set('ans', `<div class="split"><div><strong class="${p >= .5 ? 'y' : ''}">${pc(p)}</strong><small>${small ? 'Up: ' + r.label.toLowerCase() : word[0] + ': ' + esc(r.label)}</small></div><div><strong>${pc(1 - p)}</strong><small>${word[1]}</small></div><div class="bar" role="img" aria-label="${pc(p)} yes"><i style="width:${(p * 100).toFixed(1)}%"></i></div></div><p class="verdict" style="margin-top:14px">${verdict(p, r)}${ev.src && ev.src !== 'typed' ? ` <span class="mu">The target is ${ev.src === 'live' ? 'measured from live prices' : 'estimated from Coinbase'} and may be a few dollars off. Enter Kalshi's exact number above when it's close.</span>` : ''}</p>`);
  const H = [...history(ev, r).filter(x => x[0] < t - 20), [t, p]], t0 = H[0][0], pr = [...bars.filter(b => b[0] >= t0 && b[0] < t - 60).map(b => [b[0] + 60, b[4]]), [t, S]], ref = r.k.K ?? (r.k.type === 'range' ? r.k.lo ?? r.k.hi : r.k.hit), far = Math.abs(ref / S - 1) > .03, all = pr.map(x => x[1]).concat(far ? [] : ref), lo = Math.min(...all), hi = Math.max(...all), t1 = small || ev.id === 'h' ? Math.max(close, t) : t, was = H[0][1];
  set('charts', `<figure><figcaption><b>Chance over time</b><span>${H.length > 2 ? `${pc(was)} at ${clock(t0)}, now ${pc(p)}` : 'dashed line is 50%'}</span></figcaption>${chart(H, { lo: 0, hi: 1, ref: .5, color: '#F2A93B', t0, t1 })}</figure><figure><figcaption><b>Bitcoin price</b><span>${far ? `low ${usd(lo)}, high ${usd(hi)}` : `dashed line is ${usd(ref, ref % 1 ? 2 : 0)}`}</span></figcaption>${chart(pr, { lo, hi, ref: far ? NaN : ref, color: '#ECEAE4', t0, t1 })}</figure>`.replace(/<line[^>]*NaN[^>]*>/g, ''));
  if (rows.length > 1) { const N = ev.step && !full ? rows.filter((_, i) => Math.abs(i - 14) <= 6) : rows, top = Math.max(...N.map(x => ps.get(x))), cross = ev.dated ? null : N.filter(x => x.K >= S).at(-1);
    set('ladder', `${ev.rng ? `<div class="seg" role="group" aria-label="Market type"><button data-k="v:above" aria-pressed="${!range}">Above a price</button><button data-k="v:range" aria-pressed="${range}">In a range</button></div>` : ''}<table><thead><tr><th>${ev.dated ? 'Deadline' : 'Outcome'}</th><th></th><th>Yes</th><th>No</th></tr></thead><tbody>${N.map(x => `<tr data-k="row:${esc(x.id)}" aria-selected="${x === r}" class="${x === cross && !range ? 'now' : ''}"><td><button data-k="rb:${esc(x.id)}">${esc(x.label)}</button></td><td><div class="m"><i style="width:${(ps.get(x) / (range ? Math.max(top, .01) : 1) * 100).toFixed(1)}%"></i></div></td><td><b>${pc(ps.get(x))}</b></td><td class="mu">${pc(1 - ps.get(x))}</td></tr>`).join('')}</tbody></table>${ev.step ? `<button class="more" data-k="full">${full ? 'Show fewer' : 'Show more prices'}</button>` : ''}`);
  } else set('ladder', '');
  set('why', `<h2>Why ${pc(p)}?</h2><small>${esc(r.label)}</small><ol>${reasons(ev, r, p)}</ol>`);
  record(ev); document.title = small ? `${pc(p)} up · Bitcoin odds` : 'Bitcoin odds';
}
function record(ev) {
  const R = saved?.record; if (!R) return set('record', '<div><h3>Does it work?</h3></div><p>The track record has not loaded yet.</p>'); const ks = [['m5', '5-minute'], ['m15', '15-minute'], ['h', 'Hourly']], B = [5, 6, 7, 8, 9];
  // folding: an honest 30% for yes is a 70% for no
  const cell = (k, i) => { const a = R[k].bins[i], b = R[k].bins[9 - i], n = a[0] + b[0]; return n ? [(a[0] * a[1] + b[0] * (1 - b[1])) / n, (a[0] * a[2] + b[0] * (1 - b[2])) / n] : null; };
  set('record', `<div><h3>Does it work?</h3><p>Last re-tested ${when(R.at)}, on real prices from ${fmtDate(R.from)} to ${fmtDate(R.to)}.</p></div><div class="tw"><table><thead><tr><th>Market</th>${B.map(i => `<th>Said ${i * 10}–${i * 10 + 10}%</th>`).join('')}</tr></thead><tbody>${ks.map(([k, n]) => `<tr><td>${n}</td>${B.map(i => { const c = cell(k, i); return `<td>${c ? `<b>${Math.round(c[1] * 100)}%</b> <span class="mu">came true</span>` : '–'}</td>`; }).join('')}</tr>`).join('')}</tbody></table><p>A good forecast lands inside its own column's range. This tests the maths on past Coinbase prices, not on Kalshi's own results, and daily or longer markets are not tested here: there are too few of them to judge fairly.</p></div>`);
}
document.addEventListener('click', e => { const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return; const i = k.indexOf(':'), a = i < 0 ? k : k.slice(0, i), b = k.slice(i + 1); if (a === 'ev') { pick = b; full = false; mem.set('pick', b); if (innerWidth < 760) scrollTo({ top: 0 }); } else if (a === 'v') { view = b; mem.set('view', b); sel = {}; } else if (a === 'full') full = !full; else { sel[pick] = b; } draw(); });
$('tform').addEventListener('submit', e => { e.preventDefault(); const v = +$('tgt').value.replace(/[$,\s]/g, ''), S = spot(); if (!(Math.abs(v / S - 1) < .05)) { $('tgt').setCustomValidity('Enter a price close to the current one.'); $('tgt').reportValidity(); return; } for (const k of Object.keys(typed)) delete typed[k]; typed[$('tform').dataset.id] = v; mem.set('targets', typed); $('tgt').value = ''; draw(); });
$('tgt').addEventListener('input', () => $('tgt').setCustomValidity('')); $('tclr').addEventListener('click', () => { delete typed[$('tform').dataset.id]; mem.set('targets', typed); draw(); });
draw(); setInterval(draw, 1000);
