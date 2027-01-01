import { DEFAULTS } from './engine.js';
const KEY = 'nqt.v1';
export const OVERLAYS = [['trades', 'Trade zones (stop and target)', 1], ['labels', 'Entry and exit labels', 1], ['active', 'Active trade lines', 1], ['ema', 'EMA lines', 1], ['vwap', 'VWAP', 1], ['gauss', 'Gaussian Channel', 1], ['volume', 'Volume', 1], ['prev', 'Previous session high and low', 1], ['on', 'Overnight high and low', 0], ['ote', 'OTE zones', 0], ['sr', 'Support and resistance', 0], ['liq', 'Liquidity (equal highs and lows)', 0], ['fvg', 'Fair value gaps', 0], ['bos', 'Market structure (BOS and CHoCH)', 0], ['sess', 'Session shading', 0]];
const fresh = () => ({
  strat: {}, tf: '5', inst: 'NQ', theme: 'midnight', sideMin: false, compact: false, dash: null, hidden: [], ov: Object.fromEntries(OVERLAYS.map(x => [x[0], !!x[2]])), colors: {}, layout: 1, multi: ['5', '1', '15', '60'], draws: [],
  costs: { qty: 1, comm: 2.25, slip: 1 }, risk: { bal: 50000, riskPct: 0.5, dayLoss: 1000, maxDD: 2000, trail: true, target: 3000 }, mtfW: { 1: 1, 3: 1, 5: 2, 15: 3, 30: 2, 60: 3, 240: 2, D: 2 },
  alerts: { on: false, sound: 'chime', vol: 0.5, fade: true, cont: true, near: false, exit: true, news: true, newsMin: 30, feed: true, regime: false, gauss: false, prices: [], qOn: false, q0: 22, q1: 7, tfs: ['5', '15'] }, presets: [], opt: [], log: [], start: 50000, chartH: 560,
});
const obj = x => x && typeof x === 'object' && !Array.isArray(x);
/** Saved values over defaults. Lists and single values are taken whole; a wrong type keeps the default. */
const merge = (a, b) => { if (!obj(a) || !obj(b)) return a == null || b == null || Array.isArray(a) === Array.isArray(b) && typeof a === typeof b ? b : a; const o = { ...a }; for (const k in b) o[k] = merge(a[k], b[k]); return o; };
let st = fresh(); try { st = merge(st, JSON.parse(localStorage.getItem(KEY)) || {}); } catch { /* private mode: settings last for this visit */ }
export const store = st, listeners = new Set();
let tm; export const save = what => { clearTimeout(tm); tm = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* same */ } }, 150); if (what) for (const f of listeners) f(what); };
export const settings = () => ({ ...DEFAULTS, ...store.strat });
export const setStrat = (k, v) => { if (v === DEFAULTS[k]) delete store.strat[k]; else store.strat[k] = v; save('strat'); };
export const costs = () => ({ inst: store.inst, ...store.costs });
export const exportAll = () => JSON.stringify({ app: 'nq-terminal', v: 1, ...store });
/** Accepts only known keys with the same type, so a bad file can't break the app */
export function importAll(txt) {
  const j = JSON.parse(txt); if (j.app !== 'nq-terminal') throw Error('That is not a settings file from this site.');
  const f = fresh(), ok = (a, b) => a === null || Array.isArray(a) === Array.isArray(b) && typeof a === typeof b;
  for (const k in f) if (k in j && ok(f[k], j[k])) store[k] = k === 'strat' ? Object.fromEntries(Object.entries(j.strat).filter(([x, v]) => x in DEFAULTS && typeof v === typeof DEFAULTS[x])) : merge(f[k], j[k]);
  save('all');
}
export const resetAll = () => { const f = fresh(); for (const k in f) store[k] = f[k]; save('all'); };
