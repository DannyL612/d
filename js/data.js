// Loads what the cloud monitor saved, builds candles, runs the engine. Results are cached until the data or settings change.
import { aggregate, completed, run, context, emptyBars, lowerBound, sliceBars, lastBar } from './engine.js';
import { regimes } from './analytics.js';
import { sessionStart, marketStatus } from './time.js';
import { settings, store } from './store.js';
const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
export const REPO = 'DannyL612/d', BASE = local ? 'devdata/' : `https://raw.githubusercontent.com/${REPO}/data/`;
export const db = { m1: emptyBars(), h5: emptyBars(), h60: emptyBars(), markets: { s: {} }, calendar: { ev: [] }, news: { it: [] }, signals: { s: [] }, alerts: { sent: [] }, status: null, ver: 0, loadedAt: 0, err: null };
const J = async (f, d) => { const r = await fetch(BASE + f + '?t=' + Math.floor(Date.now() / 60000), { cache: 'no-store' }); if (r.status === 404 && d !== undefined) return d; if (!r.ok) throw Error(`${f}: HTTP ${r.status}`); return r.json(); };
let busy = null;
export function load() { return busy ||= (async () => {
  try {
    const status = await J('status.json');
    if (!db.status || status.lastRun !== db.status.lastRun) {
      const ix = await J('index.json'), first = !db.m1.t.length, want = first ? ix.months : ix.months.slice(-1);
      const [ms, h5, h60, markets, calendar, news, signals, alerts] = await Promise.all([Promise.all(want.map(m => J(`nq1m-${m}.json`))), first || !db.h5.t.length ? J('nq5m.json', emptyBars()) : db.h5, first || !db.h60.t.length ? J('nq60m.json', emptyBars()) : db.h60, J('markets.json', { s: {} }), J('calendar.json', { ev: [] }), J('news.json', { it: [] }), J('signals.json', { s: [] }), J('alerts.json', { sent: [] })]);
      let m1 = db.m1; for (const b of ms) m1 = m1.t.length ? joinAt(m1, b) : b;
      Object.assign(db, { m1, h5, h60, markets, calendar, news, signals, alerts, status }); db.ver++; cache.clear();
    }
    db.loadedAt = Date.now() / 1000; db.err = null;
  } catch (e) { db.err = e.message; } finally { busy = null; }
  return db;
})(); }
/** a, then everything in b from b's first time on */
function joinAt(a, b) { if (!b.t.length) return a; const k = lowerBound(a.t, b.t[0]), r = {}; for (const x of 'tohlcv') r[x] = a[x].slice(0, k).concat(b[x]); return r; }
const join = (old, neu) => { if (!neu.t.length) return old; const k = lowerBound(old.t, sessionStart(neu.t[0])); return k > 0 ? joinAt(sliceBars(old, 0, k), neu) : neu; };
const cache = new Map(), memo = (k, f) => { if (!cache.has(k)) { if (cache.size > 120) cache.delete(cache.keys().next().value); cache.set(k, f()); } return cache.get(k); };
export const now = () => Math.max(db.m1.t.at(-1) + 60 || 0, 0); // market-data clock
/** all=true keeps the candle that is still forming (for display) */
export function bars(tf, all = false) {
  return memo(`b${tf}${all}`, () => { let m = db.m1; if (tf === 'D' || tf === 'W' || +tf % 5 === 0) m = join(db.h5, m); if (tf === 'D' || tf === 'W' || +tf % 60 === 0) m = join(db.h60, m); const b = aggregate(m, tf); return all ? b : completed(b, tf, now()); });
}
export const exactFrom = () => db.m1.t.length ? db.m1.t[0] + 15 * 420 : 0;
/** Run the engine. ext = also test the older 5-minute history; needs a signal timeframe that is a multiple of 5. */
export function engine(tf, over = {}, ext = false) {
  const S = { ...settings(), ...over };
  return memo(`e${tf}|${ext}|${JSON.stringify(S)}`, () => {
    const src = ext ? join(db.h5, db.m1) : db.m1, c = context(src, S, bars('D')); if (c.sig) c.sig = completed(c.sig, S.sigTf, now());
    return run(bars(tf), { ...c, from: ext ? src.t[0] + 15 * 900 : exactFrom() }, S, S.newsOn ? db.calendar.ev.filter(x => x.impact === 'High').map(x => x.t) : []);
  });
}
/** What the optimizer's background worker needs to do the same thing */
export const payload = (tf, ext) => ({ bars: bars(tf), m1: ext ? join(db.h5, db.m1) : db.m1, daily: bars('D'), now: now(), from: ext ? (join(db.h5, db.m1).t[0] + 15 * 900) : exactFrom(), news: db.calendar.ev.filter(x => x.impact === 'High').map(x => x.t) });
export const regime = tf => memo('r' + tf, () => regimes(bars(tf)));
export const regAt = (tf, t) => { const b = bars(tf), i = lowerBound(b.t, t + 1) - 1; return regime(tf).label[i] || 'na'; };
/** live = fresh delayed candles, stale = market open but candles stopped, closed = market shut */
export function feed() {
  const T = Date.now() / 1000, mk = marketStatus(T), last = now(), age = T - last;
  if (db.err && !db.m1.t.length) return { k: 'off', label: 'Disconnected', mk, age }; if (!db.m1.t.length) return { k: 'load', label: 'Loading', mk, age };
  if (!mk.open) return { k: 'hist', label: 'Market closed', mk, age }; return age < 50 * 60 ? { k: 'delay', label: `Delayed ${Math.round(age / 60)} min`, mk, age } : { k: 'stale', label: 'Data stopped', mk, age };
}
export { lastBar };
