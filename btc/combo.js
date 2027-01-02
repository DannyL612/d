// Chance that several coins all land on the chosen side. Coins move together, so multiplying their chances is wrong;
// this draws thousands of joint moves with the coins' real recent correlation and counts how often every leg wins.
import { fat } from './model.js';
/** coin (Coinbase and Kalshi ticker) -> name. Only coins whose 15-minute up/down market was running on Kalshi on Jan 1, 2027 (ADA, BCH and TON were not) */
export const COINS = { BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana', XRP: 'XRP', DOGE: 'Dogecoin', BNB: 'BNB', HYPE: 'Hyperliquid', ZEC: 'Zcash', NEAR: 'Near' };
/** correlation of 5-minute moves. closes = one array of 1-minute closes per coin, all ending at the same minute */
export function correlate(closes) {
  const n = Math.min(...closes.map(c => c.length)), R = closes.map(c => { const x = c.slice(-n), r = []; for (let i = n - 1; i >= 5; i -= 5) r.push(Math.log(x[i] / x[i - 5])); return r; }), s = R.map(r => Math.sqrt(r.reduce((a, b) => a + b * b, 0)) || 1);
  return R.map((r, a) => R.map((q, b) => a === b ? 1 : .98 * r.reduce((x, y, k) => x + y * q[k], 0) / s[a] / s[b])); // .98 keeps the matrix solvable
}
/** joint draws as percentiles, one Float32Array per coin. Fixed seed, so chances move only when the market does */
export function draws(C, M = 8000) {
  const m = C.length, L = C.map(r => r.map(() => 0)); let sd = 1; const u = () => (sd = sd * 16807 % 2147483647) / 2147483647, g = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(6.283185307 * u());
  for (let i = 0; i < m; i++) for (let j = 0; j <= i; j++) { let s = C[i][j]; for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k]; L[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-6)) : s / L[j][j]; }
  const U = C.map(() => new Float32Array(M)); for (let k = 0; k < M; k++) { const z = C.map(g), w = Math.sqrt(2 / (g() ** 2 + g() ** 2 + g() ** 2 + g() ** 2)); for (let i = 0; i < m; i++) { let v = 0; for (let j = 0; j <= i; j++) v += L[i][j] * z[j]; U[i][k] = fat(v * w); } }
  return U;
}
/** legs = [{ u: that coin's draws, p: its chance of up, up: side chosen }] */
export function joint(legs) { const M = legs[0].u.length; let h = 0; for (let k = 0; k < M; k++) { let ok = 1; for (const l of legs) if ((l.u[k] > 1 - l.p) !== l.up) { ok = 0; break; } h += ok; } return h / M; }
/** every combo of n coins that includes the first one, each on its likelier side, best first */
export function rank(coins, n) {
  const out = [], own = c => c.up ? c.p : 1 - c.p, go = (at, set) => { if (set.length === n) { out.push({ set, p: joint(set), mult: set.reduce((a, c) => a * own(c), 1) }); return; } for (let i = at; i < coins.length; i++) go(i + 1, [...set, coins[i]]); };
  const c0 = coins.map(c => ({ ...c, up: c.p >= .5 })); coins = c0; if (coins.length >= n) go(1, [coins[0]]); return out.sort((a, b) => b.p - a.p);
}
