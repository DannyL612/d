// Derived analytics. Everything here reads engine output; nothing feeds back into the strategy.
import { nyDate, nyDay, nyHour, tradeDate, sessionStart, sessionOf, WD } from './time.js';
import { atr, dmi, ema, sma, highest, lowest, pivot, lastBar } from './engine.js';
const na = x => x !== x;
export const POINT = { NQ: 20, MNQ: 2 };

// ───────── performance at ACTUAL exit prices
/** costs: {inst, qty, comm ($ per contract per side), slip (ticks per side)} */
export function pnl(tr, k) { const pv = POINT[k.inst] || 20; return ((tr.exit - tr.entry) * tr.dir * pv - 2 * k.comm - 2 * k.slip * 0.25 * pv) * k.qty; }
export function perf(trades, k, start = 50000) {
  const T = trades.filter(x => !x.open), P = T.map(x => pnl(x, k)), n = P.length;
  const r = { n, net: 0, gp: 0, gl: 0, wins: 0, losses: 0, maxDD: 0, maxDDp: 0, streak: 0, maxL: 0, maxW: 0, eq: [{ t: n ? T[0].et : 0, v: start }], dd: [], touch: 0 };
  let e = start, pk = start, s = 0; const day = new Map();
  for (let i = 0; i < n; i++) {
    const p = P[i]; e += p; r.net += p; if (p > 0) { r.gp += p; r.wins++; s = s > 0 ? s + 1 : 1; } else { r.gl -= p; r.losses++; s = s < 0 ? s - 1 : -1; }
    if (T[i].win) r.touch++; r.maxW = Math.max(r.maxW, s); r.maxL = Math.max(r.maxL, -s); pk = Math.max(pk, e); r.maxDD = Math.max(r.maxDD, pk - e); r.maxDDp = Math.max(r.maxDDp, (pk - e) / pk);
    r.eq.push({ t: T[i].xt, v: e }); r.dd.push({ t: T[i].xt, v: e - pk }); const d = tradeDate(T[i].xt); day.set(d, (day.get(d) || 0) + p);
  }
  r.streak = s; r.wr = n ? r.wins / n : NaN; r.pf = r.gl ? r.gp / r.gl : n ? Infinity : NaN; r.exp = n ? r.net / n : NaN; r.avgW = r.wins ? r.gp / r.wins : NaN; r.avgL = r.losses ? -r.gl / r.losses : NaN; r.rr = r.avgW / -r.avgL; r.rf = r.maxDD ? r.net / r.maxDD : NaN; r.end = e; r.days = day;
  const D = [...day.values()].map(x => x / start), m = D.reduce((a, x) => a + x, 0) / D.length, sd = Math.sqrt(D.reduce((a, x) => a + (x - m) ** 2, 0) / (D.length - 1)), ds = Math.sqrt(D.reduce((a, x) => a + Math.min(x, 0) ** 2, 0) / D.length);
  r.sharpe = D.length > 4 && sd ? m / sd * Math.sqrt(252) : NaN; r.sortino = D.length > 4 && ds ? m / ds * Math.sqrt(252) : NaN;
  r.pf1R = scorePF(T); r.touchWr = n ? r.touch / n : NaN;
  return r;
}
/** The indicator's own PF: peak R of every trade that touched 1R, divided by the number of losers */
function scorePF(T) { const q = T.filter(x => !x.flat); let w = 0, l = 0; for (const x of q) { if (x.pk >= 1) w += x.pk; else if (x.real < 0) l++; } return l ? w / l : NaN; }
export function groupPerf(trades, k, key) { const g = new Map(); for (const x of trades) if (!x.open) { const y = key(x); if (!g.has(y)) g.set(y, []); g.get(y).push(x); } return [...g].map(([name, T]) => ({ name, ...perf(T, k) })); }
export const byHour = x => nyDate(x.et).getUTCHours(), byWeekday = x => WD[new Date(tradeDate(x.et) + 'T12:00Z').getUTCDay()], bySession = x => sessionOf(x.et);
export function rng(seed) { let s = seed | 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }
/** Bootstrap: resample trades with replacement */
export function monteCarlo(P, runs = 1000, start = 50000, seed = 11) {
  const R = rng(seed), n = P.length, ends = [], dds = [], paths = []; if (!n) return null;
  for (let k = 0; k < runs; k++) { let e = start, pk = e, dd = 0; const path = [e]; for (let i = 0; i < n; i++) { e += P[R() * n | 0]; pk = Math.max(pk, e); dd = Math.max(dd, pk - e); path.push(e); } ends.push(e - start); dds.push(dd); if (runs <= 2000) paths.push(path); }
  const q = (a, p) => a[Math.min(a.length - 1, Math.floor(p * a.length))]; ends.sort((a, b) => a - b); dds.sort((a, b) => a - b);
  const bands = [0.05, 0.25, 0.5, 0.75, 0.95].map(p => { const o = []; for (let i = 0; i <= n; i += Math.max(1, n / 80 | 0)) { const c = paths.map(x => x[i]).sort((a, b) => a - b); o.push(q(c, p)); } return o; });
  return { p5: q(ends, 0.05), p50: q(ends, 0.5), p95: q(ends, 0.95), dd50: q(dds, 0.5), dd95: q(dds, 0.95), lossProb: ends.filter(x => x < 0).length / runs, bands };
}

// ───────── market regime, one label per bar
export const REGIMES = { su: 'Strong bullish trend', wu: 'Weak bullish trend', sd: 'Strong bearish trend', wd: 'Weak bearish trend', con: 'Consolidation', chop: 'Choppy market', lv: 'Low volatility', hv: 'High volatility', bo: 'Breakout', rev: 'Potential reversal', na: 'Warming up' };
export function regimes(b) {
  const N = b.t.length, a = atr(b, 14), am = sma(a, 100), { adx, plus, minus } = dmi(b, 14), e = ema(b.c, 21), hh = highest(b.h, 40), ll = lowest(b.l, 40), vm = sma(Float64Array.from(b.v), 50), out = new Array(N), info = { adx, am, a, e };
  let held = 'na', cand = 'na', k = 0;
  for (let i = 0; i < N; i++) {
    let r = 'na';
    if (i > 115 && !na(adx[i]) && !na(am[i])) {
      const vr = a[i] / am[i], sl = (e[i] - e[i - 5]) / a[i], w = (hh[i] - ll[i]) / a[i], up = plus[i] > minus[i], brk = b.c[i] > hh[i - 1] || b.c[i] < ll[i - 1], vol = b.v[i] > 1.3 * vm[i];
      r = brk && vol && vr > 0.9 ? 'bo' : vr > 1.8 ? 'hv' : vr < 0.55 ? 'lv' : adx[i] >= 28 && Math.abs(sl) > 0.5 && (sl > 0) === up ? (up ? 'su' : 'sd') : adx[i] >= 28 && (sl > 0.3) !== up && Math.abs(sl) > 0.3 ? 'rev' : adx[i] >= 18 && Math.abs(sl) > 0.25 ? (sl > 0 ? 'wu' : 'wd') : w < 7 ? 'con' : 'chop';
    }
    // a new label must hold 3 bars (breakouts show at once), so the regime doesn't flicker
    if (r === held) { k = 0; } else if (r === 'bo' || held === 'na') { held = r; k = 0; } else if (r === cand) { if (++k >= 2) { held = r; k = 0; } } else { cand = r; k = 0; }
    out[i] = held;
  }
  return { label: out, ...info };
}

// ───────── chart overlays
export function structure(b, n = 5) { // market structure: BOS / CHoCH on confirmed swings, break by close
  const N = b.t.length, ev = []; let sh = null, sl = null, tr = 0;
  for (let i = 0; i < N; i++) {
    const q = i - n; if (q >= n) { if (pivot(b.h, q, n, 1)) sh = { px: b.h[q], i: q }; if (pivot(b.l, q, n, -1)) sl = { px: b.l[q], i: q }; }
    if (sh && b.c[i] > sh.px) { ev.push({ a: sh.i, z: i, px: sh.px, dir: 1, kind: tr === -1 ? 'CHoCH' : 'BOS' }); tr = 1; sh = null; }
    if (sl && b.c[i] < sl.px) { ev.push({ a: sl.i, z: i, px: sl.px, dir: -1, kind: tr === 1 ? 'CHoCH' : 'BOS' }); tr = -1; sl = null; }
  }
  return { ev, trend: tr };
}
export function fvgs(b, min = 0.25) { // 3-candle gaps of at least `min` ATR; z = bar that filled it
  const a = atr(b, 14), r = [], live = [];
  for (let i = 2; i < b.t.length; i++) {
    for (let k = live.length - 1; k >= 0; k--) { const g = live[k]; if (g.dir > 0 ? b.l[i] <= g.lo : b.h[i] >= g.hi) { g.z = i; live.splice(k, 1); } }
    const m = min * a[i]; if (na(m)) continue;
    if (b.l[i] - b.h[i - 2] >= m) { const g = { a: i - 2, lo: b.h[i - 2], hi: b.l[i], dir: 1 }; r.push(g); live.push(g); } else if (b.l[i - 2] - b.h[i] >= m) { const g = { a: i - 2, lo: b.h[i], hi: b.l[i - 2], dir: -1 }; r.push(g); live.push(g); }
  }
  return r;
}
export function srLevels(b, n = 10, max = 8) { // swing clusters, ranked by number of touches
  const a = atr(b, 14), tol = (a[lastBar(b)] || 10) * 1.2, L = [];
  for (let q = Math.max(n, b.t.length - 1500); q < b.t.length - n; q++) for (const s of [1, -1]) if (pivot(s > 0 ? b.h : b.l, q, n, s)) { const px = s > 0 ? b.h[q] : b.l[q], x = L.find(y => Math.abs(y.px - px) < tol); if (x) { x.px = (x.px * x.n + px) / (x.n + 1); x.n++; } else L.push({ px, n: 1, i: q }); }
  return L.filter(x => x.n > 1).sort((x, y) => y.n - x.n).slice(0, max);
}
export function keyLevels(m) { // from 1-minute bars: current session, overnight, previous session
  const n = m.t.length, r = {}; if (!n) return r;
  const s0 = sessionStart(m.t[n - 1]), mm = (o, p, i) => { o[p + 'H'] = Math.max(o[p + 'H'] ?? -Infinity, m.h[i]); o[p + 'L'] = Math.min(o[p + 'L'] ?? Infinity, m.l[i]); };
  let i = n - 1; r.vol = 0;
  for (; i >= 0 && m.t[i] >= s0; i--) { mm(r, 's', i); r.vol += m.v[i]; r.open = m.o[i]; const h = nyHour(m.t[i]); if (h >= 18 || h < 9.5) mm(r, 'on', i); else if (h < 16) mm(r, 'rth', i); }
  if (i >= 0) { const p0 = sessionStart(m.t[i]); r.pc = m.c[i]; for (; i >= 0 && m.t[i] >= p0; i--) mm(r, 'pd', i); }
  r.start = s0; return r;
}
/** Volume so far this session against the average at the same minute in up to 10 earlier sessions */
export function relVolume(m) {
  const n = m.t.length; if (!n) return NaN; const s0 = sessionStart(m.t[n - 1]), el = m.t[n - 1] - s0, g = new Map();
  for (let i = 0; i < n; i++) { const s = sessionStart(m.t[i]); if (m.t[i] - s <= el) g.set(s, (g.get(s) || 0) + m.v[i]); }
  const cur = g.get(s0); g.delete(s0); const a = [...g.values()].slice(-10); return a.length ? cur / (a.reduce((x, y) => x + y, 0) / a.length) : NaN;
}

// ───────── entry checklists, straight from the engine's last bar
export function checklist(r) {
  const s = r.snap, S = r.S; if (!s) return null; const P = r.vFade, Q = r.vCont, now = r.bars.t.at(-1), e = r.series, i = r.bars.t.length - 1;
  const side = (dir, fade) => {
    const L = dir > 0, A = [], add = (on, t, ok, d) => { if (on) A.push({ t, ok: !!ok, d }); }, f = (x, n = 1) => na(x) ? 'n/a' : x.toFixed(n);
    const cool = L ? (fade ? P : Q).coolL : (fade ? P : Q).coolS, adxV = fade ? s.sx : e.adx[i];
    if (fade) {
      const k = L ? s.rDn : s.rU;
      add(1, `${S.runN} ${L ? 'falling' : 'rising'} ${S.useTf ? S.sigTf + 'm ' : ''}closes in a row`, k >= S.runN, `${k} of ${S.runN}`);
      add(S.fAdx, `ADX at or below ${S.adxMax}`, s.adF, f(adxV)); add(1, 'Signal-timeframe ATR ready', s.sa > 0, f(s.sa));
      add(S.fSweep, 'Liquidity sweep', L ? s.sweepL : s.sweepS); add(S.fRsi, `RSI ${L ? 'oversold' : 'overbought'}`, L ? s.rL_ : s.rS_, f(s.sr)); add(S.oteOn, 'Price in OTE zone', L ? s.oteL : s.oteS);
    } else {
      const c = r.bars.c[i];
      add(1, `EMA ${S.emaF} ${L ? 'above' : 'below'} EMA ${S.emaS}`, L ? e.eF[i] > e.eS[i] : e.eF[i] < e.eS[i], `${f(e.eF[i])} / ${f(e.eS[i])}`);
      add(1, `Close ${L ? 'above' : 'below'} EMA ${S.emaF}`, L ? c > e.eF[i] : c < e.eF[i], f(c - e.eF[i]) + ' pts');
      add(1, `Pullback reached the EMA (last ${S.pbBars} bars)`, L ? s.pbL : s.pbS);
      add(1, `${L ? 'Bullish' : 'Bearish'} candle past the prior midpoint`, L ? c > r.bars.o[i] && c > s.hl2 : c < r.bars.o[i] && c < s.hl2);
      add(1, `Within ${S.maxDist} ATR of the EMA`, s.near, f(Math.abs(c - e.eF[i]) / e.cAtr[i], 2) + ' ATR');
      add(S.cBody, `Candle body at least ${S.minBody} ATR`, s.body, f(Math.abs(c - r.bars.o[i]) / e.cAtr[i], 2) + ' ATR');
      add(S.cAdx, `ADX at or above ${S.adxMin}`, s.adC, f(adxV)); add(S.cGc, `Close ${L ? 'above' : 'below'} the Gaussian line`, L ? s.gL : s.gS, f(c - e.gMid[i]) + ' pts');
      add(S.cRsi, 'RSI pullback confirmed', L ? s.rsL : s.rsS); add(S.cHtf, `${S.htf}m trend agrees`, L ? s.htL : s.htS); add(1, 'History warmed up (110 bars)', s.warm);
    }
    add(S.volOn, 'Volatility band allowed', s.volOk || !fade && na(s.sVol), ['Low', 'Normal', 'High'][s.sVol] || 'n/a');
    add(S.coolOn, 'Cooldown finished', now >= cool, now < cool ? Math.ceil((cool - now) / 60) + ' min left' : 'Clear');
    add(S.xEma || S.xSlope || S.xVwap || S.xBias || S.sessOn || S.newsOn, 'Your extra filters', L ? s.xL : s.xS);
    const pos = fade ? P : Q, ok = A.filter(x => x.ok).length;
    return { dir, fade, items: A, ok, n: A.length, pct: ok / A.length, open: pos.dir === dir, status: pos.dir === dir ? 'In trade' : pos.dir ? 'Busy (opposite trade open)' : ok === A.length ? 'Signal' : 'Waiting' };
  };
  const o = { fl: side(1, true), fs: side(-1, true), cl: side(1, false), cs: side(-1, false) };
  o.fade = o.fl.open ? o.fl : o.fs.open ? o.fs : o.fl.ok >= o.fs.ok ? o.fl : o.fs; o.cont = o.cl.open ? o.cl : o.cs.open ? o.cs : o.cl.ok >= o.cs.ok ? o.cl : o.cs; return o;
}
export const stateOf = p => p.dir > 0 ? 'LONG' : p.dir < 0 ? 'SHORT' : 'WAITING';
/** Seven independent trend readings, each +1, -1 or 0 */
export function votes(r, trend) {
  const e = r.series, i = r.bars.t.length - 1, c = r.bars.c[i], S = r.S;
  return [[`EMA ${S.emaF} against EMA ${S.emaS}`, e.eF[i] - e.eS[i]], ['Fast EMA slope', e.eF[i] - e.eF[i - 3]], ['Gaussian direction', e.gMid[i] - e.gMid[i - 1]], ['Price against Gaussian', c - e.gMid[i]], ['Price against VWAP', c - e.vwap[i]], ['RSI against 50', e.rsi[i] - 50], ['Swing structure', trend || 0]].map(([n, v]) => [n, na(v) ? 0 : Math.sign(v)]);
}
export const bias = (r, trend) => { const v = votes(r, trend); return Math.round(100 * v.reduce((a, x) => a + x[1], 0) / v.length); };
export function corr(a, b) { const n = Math.min(a.length, b.length); if (n < 10) return NaN; a = a.slice(-n); b = b.slice(-n); const m = x => x.reduce((p, q) => p + q, 0) / n, A = m(a), B = m(b); let s = 0, x = 0, y = 0; for (let i = 0; i < n; i++) { s += (a[i] - A) * (b[i] - B); x += (a[i] - A) ** 2; y += (b[i] - B) ** 2; } return s / Math.sqrt(x * y); }
