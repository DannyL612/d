// Chance model for Bitcoin price markets. Kalshi's own odds are never an input.
// Price is a random walk whose size comes from recent volatility (and options volatility for longer waits), with fat tails.
// Momentum is left out on purpose: over 45 days of 1-minute prices, following it was right 47-50% of the time.
import { nyOffset, nyWall, nyDate } from '../js/time.js';
const DAY = 1440, YEAR = 525600;
/** Student-t, 4 degrees of freedom, scaled to variance 1 */
export const fat = z => { const t = z * Math.SQRT2, u = t / Math.sqrt(t * t + 4); return .5 + .75 * (u - u * u * u / 3); };
export function norm(z) { const q = 1 / (1 + .2316419 * Math.abs(z)), p = .3989423 * Math.exp(-z * z / 2) * q * (.3193815 + q * (-.3565638 + q * (1.781478 + q * (-1.821256 + q * 1.330274)))); return z > 0 ? 1 - p : p; }
/** variance per minute just before bar i, from 30 minutes, 4 hours and 24 hours of 1-minute closes */
export function variances(close, i = close.length) { const v = w => { let s = 0; for (let k = i - w; k < i; k++) s += Math.log(close[k] / close[k - 1]) ** 2; return s / w; }; const a = v(30), b = v(240), c = v(1440); return { m30: a, h4: b, d1: c, mix: .4 * a + .3 * b + .3 * c }; }
// share of the forecast taken from options-implied volatility: 1% at an hour, 25% at a day, 62% at 5 days
const optW = (T, iv) => iv ? T / (T + 3 * DAY) : 0;
/** typical move (one standard deviation, in log price) over T minutes. avg = result is a 60-second average */
export function spread(T, vm, iv = 0, avg = true, extra = 0) {
  const w = optW(T, iv), g = 1 + .035 * Math.log(Math.max(1, T / 15)), mins = !avg ? T : T >= 1 ? T - 2 / 3 : T ** 3 / 3;
  return Math.sqrt(((1 - w) * vm * g * g + w * iv * iv / YEAR) * mins + 36e-10 + extra * extra); // 36e-10: our price differs from the official index by roughly $3
}
/** chance the settlement average ends at or above K. known = average so far inside the final minute */
export function pAbove({ S, K, T, vm, iv, known, extra }) {
  if (T <= 0) return known == null ? NaN : +(known >= K);
  const m = T < 1 && known != null ? (1 - T) * known + T * S : S, s = spread(T, vm, iv, true, extra), z = (Math.log(m / K) - s * s / 2) / s, w = optW(T, iv);
  return (1 - w) * fat(z) + w * norm(z);
}
/** chance price touches K at any moment before the deadline */
export function pTouch({ S, K, T, vm, iv, up }) {
  if (up ? S >= K : S <= K) return 1; if (T <= 0) return 0;
  const s = spread(T, vm, iv, false), b = Math.log(K / S), d = up ? -1 : 1;
  return Math.min(1, norm((d * b - s * s / 2 * (up ? 1 : -1)) / s) + Math.exp(-b) * norm((d * b + s * s / 2 * (up ? 1 : -1)) / s));
}
/** chance price reaches `hit` before `other`, and before the deadline (two barriers, exact series) */
export function pFirst({ S, hit, other, T, vm, iv }) {
  const lo = Math.min(hit, other), hi = Math.max(hit, other), low = hit < other; if (low ? S <= lo : S >= hi) return 1; if (S <= lo || S >= hi || T <= 0) return 0;
  const tau = spread(T, vm, iv, false) ** 2, L = Math.log(hi / lo), x = low ? Math.log(S / lo) : Math.log(hi / S), nu = low ? -.5 : .5; let q = 0;
  for (let k = 1; k < 400; k++) { const a = k * k * Math.PI ** 2 / (2 * L * L), e = Math.exp(-a * tau); if (e < 1e-12) break; q += k * Math.sin(k * Math.PI * x / L) * e / (nu * nu / 2 + a); }
  return Math.min(1, Math.max(0, (low ? hi - S : S - lo) / (hi - lo) - Math.exp(-nu * x - nu * nu * tau / 2) * Math.PI / (L * L) * q));
}
/** one entry point for every kind of market */
export function chance(k, e) {
  if (k.type === 'point') { const p = pAbove({ ...e, K: k.K }); return k.up === false ? 1 - p : p; }
  if (k.type === 'range') return Math.max(0, (k.lo == null ? 1 : pAbove({ ...e, K: k.lo })) - (k.hi == null ? 0 : pAbove({ ...e, K: k.hi })));
  if (k.type === 'touch') return pTouch({ ...e, K: k.K, up: k.up });
  return pFirst({ ...e, hit: k.hit, other: k.other });
}

const next = (t, s) => (Math.floor(t / s) + 1) * s;
/** the next 5 PM New York time, optionally on a Friday */
export function fivePM(t, friday) { for (let k = 0; k < 9; k++) { const w = nyWall(t) + k * 86400, u = w - w % 86400 + 61200, x = u - nyOffset(u - nyOffset(t)); if (x > t && (!friday || nyDate(x).getUTCDay() === 5)) return x; } }
/** markets that follow a fixed timetable and price ladder, so they never depend on a saved list */
export function timetable(t) {
  const hr = next(t, 3600), d = fivePM(t), w = fivePM(t, true), out = [{ id: 'm5', series: 'KXBTC5M', name: 'Next 5 minutes', open: next(t, 300) - 300, close: next(t, 300) }, { id: 'm15', series: 'KXBTC15M', name: 'Next 15 minutes', open: next(t, 900) - 900, close: next(t, 900) }];
  if (hr !== d) out.push({ id: 'h', series: 'KXBTCD', name: 'This hour', open: hr - 3600, close: hr, step: 100 });
  if (d !== w) out.push({ id: 'd', series: 'KXBTCD', name: 'Daily', open: d - 86400, close: d, step: 250 });
  out.push({ id: 'w', series: 'KXBTCD', name: 'Weekly', open: w - 7 * 86400, close: w, step: 500 });
  return out;
}
/** how a listed market is decided, read from its rules. null = not something price maths can answer */
export function kindOf(series, m) {
  const r = m.rules || '', K = m.floor ?? m.cap;
  if (!/BTC|BITCOIN|BTX/.test(series) || /ETH|SOL|HYPE|DOM|DIFF|MSTR|COUNTRY|HALF|FORK|MAG7|DJT/.test(series)) return null;
  const two = r.match(/\$\s?([\d,.]+\d)[^$]*before[^$]*\$\s?([\d,.]+\d)/i); if (/VS\d/.test(series) && two) return { type: 'first', hit: +two[1].replace(/,/g, ''), other: +two[2].replace(/,/g, '') };
  if (!(K > 1000)) return null;
  if (/ever (above|below)|(reach|hit|touch)(es|s)?\b|at any (time|point)|is (above|below) .* (before|by) /i.test(r)) return { type: 'touch', up: m.type !== 'less' && !/ever below|falls? below|is below/i.test(r), K };
  if (/average/i.test(r)) return m.type === 'between' ? { type: 'range', lo: m.floor, hi: m.cap } : { type: 'point', up: m.type !== 'less', K };
  return null;
}
/** replay the model over past minutes as if they were Kalshi markets. o, c = 1-minute opens and closes on a whole-minute grid starting at t0 */
export function replay(t0, o, c) {
  const A = i => (o[i] + c[i]) / 2, mk = () => ({ n: 0, brier: 0, bins: Array.from({ length: 10 }, () => [0, 0, 0]) }), R = { m5: mk(), m15: mk(), h: mk() }, add = (r, p, y) => { const b = r.bins[Math.min(9, p * 10 | 0)]; b[0]++; b[1] += p; b[2] += y; r.n++; r.brier += (p - y) ** 2; };
  const ln2 = new Float64Array(c.length + 1); for (let i = 1; i < c.length; i++) ln2[i + 1] = ln2[i] + Math.log(c[i] / c[i - 1]) ** 2; const v = (i, w) => (ln2[i] - ln2[i - w]) / w;
  const off = (60 - Math.floor(t0 / 60) % 60) % 60;
  for (let s = 1441 + (off - 1441 % 60 + 60) % 60; s + 60 < c.length; s += 60) for (const [k, L] of [['m5', 5], ['m15', 15], ['h', 60]]) for (let a = s; a < s + 60; a += L) for (let e = 0; e < L; e += L === 60 ? 5 : 1) {
    const i = a + e, S = c[i - 1], T = L - e, vm = .4 * v(i, 30) + .3 * v(i, 240) + .3 * v(i, 1440), end = A(a + L - 1); if (!(vm > 0)) continue;
    if (L < 60) add(R[k], pAbove({ S, K: A(a - 1), T, vm }), +(end >= A(a - 1)));
    else { const K0 = Math.round(S / 100), sd = spread(T, vm) * S; for (let q = -6; q <= 6; q++) { const K = (K0 + q) * 100; if (Math.abs(S - K) < 3 * sd) add(R[k], pAbove({ S, K, T, vm }), +(end >= K)); } }
  }
  for (const r of Object.values(R)) { r.brier = +(r.brier / (r.n || 1)).toFixed(4); r.bins = r.bins.map(([n, p, y]) => n ? [n, +(p / n).toFixed(3), +(y / n).toFixed(3)] : [0, 0, 0]); }
  return R;
}
