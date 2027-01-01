// Deterministic synthetic 1-minute candles on real CME hours. TEST DATA ONLY, never shown on the site.
import { nyDate } from '../js/time.js';
import { emptyBars } from '../js/engine.js';
export function synth(days = 8, seed = 7, start = Date.UTC(2026, 10, 29, 23) / 1000) {
  let s = seed; const R = () => (s = (s * 16807) % 2147483647) / 2147483647, N = () => Math.sqrt(-2 * Math.log(R() || 1e-9)) * Math.cos(6.283 * R());
  const b = emptyBars(); let p = 25000, vol = 6, dr = 0; const q = x => Math.round(x * 4) / 4;
  for (let t = start; t < start + days * 86400; t += 60) {
    const d = nyDate(t), h = d.getUTCHours() + d.getUTCMinutes() / 60, w = d.getUTCDay();
    if (w === 6 || w === 5 && h >= 17 || w === 0 && h < 18 || h >= 17 && h < 18) continue;
    vol = Math.max(2, vol * 0.99 + 0.01 * (h > 9.5 && h < 16 ? 14 : 5) + N() * 0.15); if (R() < 0.01) dr = N() * 1.5;
    const o = q(p), c = q(p + dr + N() * vol), hi = q(Math.max(o, c) + Math.abs(N()) * vol * 0.5), lo = q(Math.min(o, c) - Math.abs(N()) * vol * 0.5);
    b.t.push(t); b.o.push(o); b.h.push(hi); b.l.push(lo); b.c.push(c); b.v.push(Math.round(50 + R() * 400)); p = c;
  }
  return b;
}
