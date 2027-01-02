// Saves which Bitcoin markets Kalshi has open (names, price levels, deadlines; its odds are dropped here and never reach the site)
// and re-tests the chance model on fresh prices. usage: node worker/btc.mjs <data dir>
import fs from 'node:fs'; import path from 'node:path';
import { replay } from '../btc/model.js';
const F = path.join(process.argv[2] || 'data', 'btc.json'), NOW = Math.floor(Date.now() / 1000), sleep = ms => new Promise(r => setTimeout(r, ms));
let out = {}; try { out = JSON.parse(fs.readFileSync(F, 'utf8')); } catch {}
const errors = [];
async function get(u) { for (let k = 0; ; k++) try { const r = await fetch(u, { headers: { 'user-agent': 'btc-odds/1.0 (+https://github.com/DannyL612/d)' }, signal: AbortSignal.timeout(20000) }); if (!r.ok) throw Error('HTTP ' + r.status); return await r.json(); } catch (e) { if (k >= 2) throw Error(new URL(u).host + ': ' + e.message); await sleep(1500 * (k + 1)); } }
const K = 'https://api.elections.kalshi.com/trade-api/v2', FIXED = /^KXBTC(5M|15M|D)?$/; // these follow a timetable the page works out itself
try {
  const all = (await get(K + '/series?category=Crypto')).series.filter(s => (/BTC|BITCOIN|BTXMIN/.test(s.ticker) || /bitcoin|\bbtc\b/i.test(s.title)) && !/^KXBCH/.test(s.ticker) && !FIXED.test(s.ticker)), ev = [];
  for (const s of all) { const e = (await get(`${K}/events?series_ticker=${encodeURIComponent(s.ticker)}&status=open&with_nested_markets=true&limit=200`)).events || []; for (const x of e) { const m = (x.markets || []).filter(m => m.status === 'active' || m.status === 'open').map(m => ({ id: m.ticker, sub: m.yes_sub_title, type: m.strike_type, floor: m.floor_strike, cap: m.cap_strike, open: Date.parse(m.open_time) / 1000, close: Date.parse(m.close_time) / 1000, rules: (m.rules_primary || '').slice(0, 400) })); if (m.length) ev.push({ series: s.ticker, id: x.event_ticker, title: x.title, m }); } await sleep(120); }
  out.events = ev; out.listAt = NOW;
} catch (e) { errors.push('Market list: ' + e.message); }
if (NOW - (out.record?.at || 0) > 12 * 3600) try {
  const C = new Map(), end = NOW - NOW % 60, days = 30;
  for (let e = end; e > end - days * 86400; e -= 18000) { for (const c of await get(`https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=60&start=${new Date((e - 18000) * 1000).toISOString()}&end=${new Date((e - 60) * 1000).toISOString()}`)) C.set(c[0], c); await sleep(150); }
  const t0 = Math.min(...C.keys()), n = (Math.max(...C.keys()) - t0) / 60 + 1, o = [], c = []; let p = C.get(t0)[3];
  for (let i = 0; i < n; i++) { const k = C.get(t0 + i * 60); o.push(k ? k[3] : p); c.push(p = k ? k[4] : p); }
  if (n < days * 1000) throw Error('only ' + n + ' minutes of prices'); out.record = { at: NOW, from: t0 + 86400, to: t0 + n * 60, ...replay(t0, o, c) };
} catch (e) { errors.push('Record: ' + e.message); }
out.errors = errors; out.at = NOW; fs.writeFileSync(F, JSON.stringify(out)); console.log(JSON.stringify({ events: out.events?.length, errors }));
