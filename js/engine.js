// CONT/FADE ALGO engine: a port of pine/cont-fade-algo.pine. No DOM, no network: used by the site, the cloud monitor and the tests.
// Bars are {t,o,h,l,c,v} arrays of numbers (struct of arrays), t = bar OPEN time in unix seconds.
import { nyDate, nyWall, sessionStart, sessionOf, tradeDate } from './time.js';
const NA = NaN, na = x => x !== x;

export const TFS = [['1', '1m'], ['2', '2m'], ['3', '3m'], ['5', '5m'], ['10', '10m'], ['15', '15m'], ['30', '30m'], ['45', '45m'], ['60', '1H'], ['120', '2H'], ['240', '4H'], ['D', 'Daily'], ['W', 'Weekly']];
export const tfLabel = k => (TFS.find(x => x[0] === k) || [0, k + 'm'])[1];

/** Every input of the Pine script that changes a calculation, with its original default. */
export const DEFAULTS = Object.freeze({
  fadeOn: true, contOn: false, eodHour: 17, armFlat: false, flatTime: 0,
  closeBy: 'Original', trailAt: 2, trailGap: 2,
  slPts: 10, r1: 1, r2: 2, r3: 2.5, avgFall: 100, winR: 1,
  emaF: 9, emaS: 21, pbBars: 5, maxDist: 1.1, cRsi: false,
  fSweep: false, fRsi: false, fAdx: true, cAdx: true, adxLen: 25, adxMax: 55, adxMin: 10,
  cHtf: false, htf: '5', htfLen: 15, cBody: true, minBody: 0.35, cGc: true,
  runN: 2, useTf: true, sigTf: '7',
  coolOn: true, coolN: 2, coolF: 25, coolC: 9, pauseOn: false,
  oteOn: false, oteTh: 0.705,
  runner: true, capGive: true, capAt: 6, capGap: 2, exitMd: 'ATR Trail', atrF: 2.75, atrC: 2.25,
  slAtr: true, slMult: 0.5, fWide: false, fBuf: 0.15, fCap: 2, cWide: true, cBuf: 0.05, cCap: 2.5,
  swStr: 6, swHist: 250, eqTol: 6,
  volOn: true, volL: true, volM: true, volH: true,
  gSrc: 'hlc3', gPoles: 4, gPer: 144, gMult: 1.414, gLag: false, gFast: false,
  rsiLen: 14, rsiMaLen: 14, rsiOb: 70, rsiOs: 30,
  // Site extras. All off, so the defaults above are your original strategy untouched.
  xEma: false, xSlope: false, xVwap: false, xBias: false, sessOn: false, sAsia: true, sLondon: true, sNy: true, sClose: true, newsOn: false, newsMin: 15,
});

// ───────── series maths, same seeding as Pine
export function rma(x, n) {
  const r = new Float64Array(x.length).fill(NA); let s = 0, k = 0, p = NA;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    if (na(p)) { if (na(v)) { s = 0; k = 0; continue; } s += v; if (++k === n) r[i] = p = s / n; }
    else r[i] = p = na(v) ? p : (p * (n - 1) + v) / n;
  }
  return r;
}
export function sma(x, n) {
  const r = new Float64Array(x.length).fill(NA); let s = 0, k = 0;
  for (let i = 0; i < x.length; i++) {
    if (na(x[i])) { s = 0; k = 0; continue; }
    s += x[i]; k++;
    if (k > n) { s -= x[i - n]; k = n; }
    if (k === n) r[i] = s / n;
  }
  return r;
}
export function ema(x, n) {
  const r = new Float64Array(x.length).fill(NA), a = 2 / (n + 1); let p = NA, s = 0, k = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    if (na(p)) { if (na(v)) { s = 0; k = 0; continue; } s += v; if (++k === n) r[i] = p = s / n; }
    else r[i] = p = a * v + (1 - a) * p;
  }
  return r;
}
function ext(x, n, sign) { // rolling max (sign 1) or min (sign -1)
  const N = x.length, r = new Float64Array(N).fill(NA), q = new Int32Array(N); let a = 0, b = 0;
  for (let i = 0; i < N; i++) {
    while (b > a && (x[q[b - 1]] - x[i]) * sign <= 0) b--;
    q[b++] = i;
    if (q[a] <= i - n) a++;
    if (i >= n - 1) r[i] = x[q[a]];
  }
  return r;
}
export const highest = (x, n) => ext(x, n, 1), lowest = (x, n) => ext(x, n, -1);
export function trueRange(b, first = true) {
  const r = new Float64Array(b.t.length);
  for (let i = 0; i < r.length; i++) r[i] = i ? Math.max(b.h[i] - b.l[i], Math.abs(b.h[i] - b.c[i - 1]), Math.abs(b.l[i] - b.c[i - 1])) : first ? b.h[0] - b.l[0] : NA;
  return r;
}
export const atr = (b, n) => rma(trueRange(b), n);
export function dmi(b, n) {
  const N = b.t.length, pd = new Float64Array(N).fill(NA), md = new Float64Array(N).fill(NA);
  for (let i = 1; i < N; i++) { const u = b.h[i] - b.h[i - 1], d = b.l[i - 1] - b.l[i]; pd[i] = u > d && u > 0 ? u : 0; md[i] = d > u && d > 0 ? d : 0; }
  const tr = rma(trueRange(b, false), n), P = rma(pd, n), M = rma(md, n), dx = new Float64Array(N).fill(NA);
  for (let i = 0; i < N; i++) { if (na(tr[i])) { P[i] = M[i] = NA; continue; } P[i] = tr[i] ? 100 * P[i] / tr[i] : i ? P[i - 1] : NA; M[i] = tr[i] ? 100 * M[i] / tr[i] : i ? M[i - 1] : NA; const s = P[i] + M[i]; dx[i] = Math.abs(P[i] - M[i]) / (s || 1); }
  const adx = rma(dx, n);
  for (let i = 0; i < N; i++) adx[i] *= 100;
  return { plus: P, minus: M, adx };
}
export function rsi(x, n) {
  const N = x.length, u = new Float64Array(N).fill(NA), d = new Float64Array(N).fill(NA);
  for (let i = 1; i < N; i++) { const c = x[i] - x[i - 1]; u[i] = Math.max(c, 0); d[i] = Math.max(-c, 0); }
  const U = rma(u, n), D = rma(d, n), r = new Float64Array(N).fill(NA);
  for (let i = 0; i < N; i++) if (!na(U[i])) r[i] = D[i] === 0 ? 100 : U[i] === 0 ? 0 : 100 - 100 / (1 + U[i] / D[i]);
  return r;
}
function gauss(x, per, poles) {
  const beta = (1 - Math.cos(2 * Math.PI / per)) / (2 ** (1 / poles) - 1), a = -beta + Math.sqrt(beta * beta + 2 * beta);
  const st = new Float64Array(poles).fill(NA), r = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) { let v = x[i]; for (let k = 0; k < poles; k++) { const p = st[k]; v = na(p) ? v : a * v + (1 - a) * p; st[k] = v; } r[i] = v; }
  return r;
}
export function gaussian(b, S) {
  const N = b.t.length, shift = S.gLag ? Math.trunc((S.gPer - 1) / (2 * S.gPoles)) : 0;
  const src = new Float64Array(N);
  for (let i = 0; i < N; i++) src[i] = S.gSrc === 'close' ? b.c[i] : S.gSrc === 'hl2' ? (b.h[i] + b.l[i]) / 2 : S.gSrc === 'ohlc4' ? (b.o[i] + b.h[i] + b.l[i] + b.c[i]) / 4 : (b.h[i] + b.l[i] + b.c[i]) / 3;
  const lag = x => S.gLag ? x.map((v, i) => v + (i >= shift ? v - x[i - shift] : 0)) : x;
  const gs = lag(src), gt = lag(trueRange(b));
  const mid = gauss(gs, S.gPer, S.gPoles), rng = gauss(gt, S.gPer, S.gPoles);
  if (S.gFast) { const m1 = gauss(gs, S.gPer, 1), r1 = gauss(gt, S.gPer, 1); for (let i = 0; i < N; i++) { mid[i] = (mid[i] + m1[i]) / 2; rng[i] = (rng[i] + r1[i]) / 2; } }
  const hi = new Float64Array(N), lo = new Float64Array(N);
  for (let i = 0; i < N; i++) { hi[i] = mid[i] + rng[i] * S.gMult; lo[i] = mid[i] - rng[i] * S.gMult; }
  return { mid, hi, lo };
}

// ───────── candles
export const emptyBars = () => ({ t: [], o: [], h: [], l: [], c: [], v: [] });
export const lastBar = b => b.t.length - 1;
export function sliceBars(b, a, z) { const r = {}; for (const k of 'tohlcv') r[k] = b[k].slice(a, z); return r; }
/** First index with t >= x */
export function lowerBound(t, x) { let a = 0, z = t.length; while (a < z) { const m = (a + z) >> 1; if (t[m] < x) a = m + 1; else z = m; } return a; }
/** Build tf candles from 1-minute candles, anchored to the 18:00 NY session open like TradingView */
export function aggregate(m, tf) {
  if (tf === '1') return m;
  const r = emptyBars(), step = +tf * 60; let cur = -1, n = -1;
  for (let i = 0; i < m.t.length; i++) {
    const t = m.t[i]; let k;
    if (tf === 'W') { const s = sessionStart(t), d = nyDate(s + 8 * 3600).getUTCDay(); k = s - ((d + 6) % 7) * 86400; if (cur > 0 && Math.abs(k - cur) < 7200) k = cur; }
    else { const s = sessionStart(t); k = tf === 'D' ? s : s + Math.floor((t - s) / step) * step; }
    if (k !== cur) { cur = k; n++; r.t.push(k); r.o.push(m.o[i]); r.h.push(m.h[i]); r.l.push(m.l[i]); r.c.push(m.c[i]); r.v.push(m.v[i]); }
    else { if (m.h[i] > r.h[n]) r.h[n] = m.h[i]; if (m.l[i] < r.l[n]) r.l[n] = m.l[i]; r.c[n] = m.c[i]; r.v[n] += m.v[i]; }
  }
  return r;
}
/** For each chart time: index of the COMPLETED higher bar, i.e. [1] + lookahead_on in Pine. -1 when none. */
function prevIndex(ct, ht) {
  const r = new Int32Array(ct.length); let j = -1;
  for (let i = 0; i < ct.length; i++) { while (j + 1 < ht.length && ht[j + 1] <= ct[i]) j++; r[i] = j - 1; }
  return r;
}

const newStat = () => ({ n: 0, wins: 0, losses: 0, t1: 0, t2: 0, av: 0, sumR: 0, winSum: 0, winPts: 0, peakSum: 0, maxR: 0, reach: 0, slLost: 0, realUp: 0, realDn: 0 });
const newPos = () => ({ dir: 0, fade: true, entry: 0, stop: 0, floor: 0, risk: 0, peak: 0, bar: 0, avgPts: 0, guide: NA, guideHit: false, lossL: 0, lossS: 0, coolL: 0, coolS: 0, blockDir: 0 });

/**
 * @param b    completed chart candles
 * @param ctx  {sig, htf, daily}: completed candles of the signal timeframe, HTF and daily (daily optional)
 * @param set  settings, merged over DEFAULTS
 * @param news sorted unix seconds of high-impact events, only used when newsOn
 */
export function run(b, ctx, set = {}, news = []) {
  const S = { ...DEFAULTS, ...set }, N = b.t.length, { t, o, h, l, c } = b;
  const g = S.useTf ? ctx.sig : b, G = g.t.length, d = ctx.daily;
  // signal timeframe
  const up = new Int32Array(G), dn = new Int32Array(G), gAtr = atr(g, 14), gAdx = dmi(g, S.adxLen).adx, gRsi = rsi(g.c, S.rsiLen), gAs = sma(gAtr, 100);
  for (let i = 1; i < G; i++) { up[i] = g.c[i] > g.c[i - 1] ? up[i - 1] + 1 : 0; dn[i] = g.c[i] < g.c[i - 1] ? dn[i - 1] + 1 : 0; }
  const gi = prevIndex(t, g.t), di = prevIndex(t, d.t);
  const hi_ = S.cHtf && ctx.htf ? prevIndex(t, ctx.htf.t) : null, hE = hi_ ? ema(ctx.htf.c, S.htfLen) : null;
  // chart timeframe
  const cAtr = atr(b, 14), eF = ema(c, S.emaF), eS = ema(c, S.emaS), cDmi = dmi(b, S.adxLen), cAdx = cDmi.adx, gc = gaussian(b, S);
  const rC = rsi(c, S.rsiLen), rMa = sma(rC, S.rsiMaLen), rD = rC.map((x, i) => x - rMa[i]), rMin = lowest(rD.map(x => na(x) ? Infinity : x), S.pbBars), rMax = highest(rD.map(x => na(x) ? -Infinity : x), S.pbBars);
  const loP = lowest(l, S.pbBars), hiP = highest(h, S.pbBars), hi10 = highest(h, 10), lo10 = lowest(l, 10), rHi = highest(h, 50), rLo = lowest(l, 50);
  const vw = vwap(b);
  const his = [], los = [], rawH = [], rawL = [];
  const trades = [], total = newStat(), days = new Map(); let today = newStat();
  const main = newPos(), vF = newPos(), vC = newPos();
  const fSigs = new Int8Array(N), cSigs = new Int8Array(N), sA = new Float64Array(N).fill(NA);
  const eodShift = (24 - S.eodHour) * 3600; let day = null, nw = 0;

  const addLvl = (a, px, i) => { const q = a.find(x => Math.abs(x.px - px) <= S.eqTol); if (q) { q.eq = true; q.bar = i - S.swStr; } else a.push({ px, bar: i - S.swStr, eq: false }); };
  const prune = (a, i) => { while (a.length && i - a[0].bar > S.swHist) a.shift(); };
  const peakR = p => (p.peak - p.entry) * p.dir / p.risk + 1e-10; // Pine compares floats with a small tolerance
  const record = (s, p, px, stopped) => {
    const pk = peakR(p), real = (px - p.entry) * p.dir / p.risk, win = pk >= S.winR;
    s.n++; if (win) { s.wins++; s.winSum += pk; s.winPts += pk * p.risk; s.reach += pk * p.risk; } else if (real < 0) { s.losses++; if (stopped) s.slLost -= real * p.risk; }
    if (pk >= S.r2) s.t1++; if (pk >= S.r3) s.t2++; if (pk * p.risk >= p.avgPts) s.av++;
    s.sumR += win ? pk : real; s.peakSum += pk; if (pk > s.maxR) s.maxR = pk; if (real > 0) s.realUp += real; else s.realDn -= real;
  };
  const close = (p, px, stopped, flat, live, i, why) => {
    const pk = peakR(p), lost = stopped && pk < S.r2;
    if (S.coolOn && lost) {
      const until = t[i] + (p.fade ? S.coolF : S.coolC) * 60;
      if (p.dir > 0) { if (++p.lossL >= S.coolN) { p.coolL = until; p.lossL = 0; } } else if (++p.lossS >= S.coolN) { p.coolS = until; p.lossS = 0; }
    }
    if (S.pauseOn && p.fade && lost && pk < 1) p.blockDir = p.dir;
    if (live) {
      if (!flat) { record(total, p, px, stopped); record(today, p, px, stopped); }
      const tr = p.trade;
      Object.assign(tr, { exit: px, xi: i, xt: t[i], peak: p.peak, pk, real: (px - p.entry) * p.dir / p.risk, flat, win: pk >= S.winR && !flat, why, open: false });
      p.trade = null;
    }
    p.dir = 0;
  };
  const widen = (entry, dir, risk, fade, i, sa) => {
    if (!(fade ? S.fWide : S.cWide) || !S.slAtr) return risk;
    const buf = (fade ? S.fBuf : S.cBuf) * sa, cap = risk * (fade ? S.fCap : S.cCap); let best = NA;
    const see = px => { const q = (entry - px) * dir; if (q > risk && q <= cap) best = na(best) ? q : Math.min(best, q); };
    for (const x of dir > 0 ? rawL : rawH) see(x.px);
    if (di[i] >= 0) see(dir > 0 ? d.l[di[i]] : d.h[di[i]]);
    const w = Math.min(best + buf, cap);
    return na(w) ? risk : w;
  };
  const step = (p, fs, cs, eod, manual, live, i, sa, rU, rDn) => {
    let closed = false;
    if (p.dir) {
      const dir = p.dir, adv = dir > 0 ? l[i] : h[i], fav = dir > 0 ? h[i] : l[i], push = () => { p.peak = dir > 0 ? Math.max(p.peak, fav) : Math.min(p.peak, fav); };
      if (eod) close(p, o[i], false, true, live, i, 'End of day');
      else if ((adv - p.floor) * dir <= 0) {
        if (peakR(p) >= S.r2) push();
        close(p, dir > 0 ? Math.min(o[i], p.floor) : Math.max(o[i], p.floor), true, false, live, i, p.floor === p.stop ? 'Stop' : 'Trail'); closed = true;
      } else {
        push(); const pk = peakR(p), sep = S.closeBy === 'Separate';
        if (!p.guideHit) { if (!na(p.guide) && (adv - p.guide) * dir <= 0) p.guideHit = true; else if (pk >= S.trailAt) p.guide = p.peak - dir * S.trailGap * p.risk; }
        if (pk >= S.r2 && (sep ? S.trailAt > S.r2 : !S.runner)) { p.peak = p.entry + dir * S.r2 * p.risk; close(p, p.peak, false, false, live, i, 'Target'); closed = true; }
        else {
          let nf = NA;
          if (sep) nf = p.guide;
          else if (S.runner && S.capGive && pk >= S.r2) {
            if (S.exitMd === 'ATR Trail') nf = p.peak - dir * (p.fade ? S.atrF : S.atrC) * sa;
            else if (S.exitMd === 'Staged Ratchet') nf = p.entry + dir * (Math.floor(pk / 2) * 2 - 2) * p.risk;
            else if (pk >= S.capAt) nf = p.peak - dir * S.capGap * p.risk;
          }
          if (!na(nf)) p.floor = dir > 0 ? Math.max(p.floor, nf) : Math.min(p.floor, nf);
          if (manual) { close(p, c[i], false, true, live, i, 'Manual flatten'); closed = true; }
        }
      }
    }
    if (p.blockDir === 1 && rDn === 0 || p.blockDir === -1 && rU === 0) p.blockDir = 0;
    const okF = fs !== 0 && t[i] >= (fs > 0 ? p.coolL : p.coolS) && fs !== p.blockDir, okC = cs !== 0 && t[i] >= (cs > 0 ? p.coolL : p.coolS);
    if (!p.dir && !closed && !manual && (okF || okC)) {
      const dir = okF ? fs : cs, base = S.slAtr ? (na(S.slMult * sa) ? S.slPts : S.slMult * sa) : S.slPts;
      p.dir = dir; p.fade = okF; p.entry = c[i]; p.risk = widen(c[i], dir, base, okF, i, sa); p.stop = c[i] - dir * p.risk; p.floor = p.stop; p.peak = c[i]; p.bar = i; p.guide = NA; p.guideHit = false;
      p.avgPts = total.wins > 0 ? total.winPts / total.wins : S.avgFall;
      if (live) { p.trade = { ei: i, et: t[i], dir, fade: okF, entry: p.entry, stop: p.stop, risk: p.risk, tp: p.entry + dir * S.r2 * p.risk, sess: sessionOf(t[i]), open: true }; trades.push(p.trade); }
    }
  };

  let snap = null;
  for (let i = 0; i < N; i++) {
    const k = gi[i], ok = k >= 0, sa = ok ? gAtr[k] : NA, sx = ok ? gAdx[k] : NA, sr = ok ? gRsi[k] : NA, rU = ok ? up[k] : 0, rDn = ok ? dn[k] : 0;
    sA[i] = sa;
    const vr = ok ? sa / gAs[k] : NA, sVol = ok ? (vr < 0.75 ? 0 : vr > 1.5 ? 2 : 1) : NA;
    const pdh = di[i] >= 0 ? d.h[di[i]] : NA, pdl = di[i] >= 0 ? d.l[di[i]] : NA;
    const q = i - S.swStr;
    if (q >= S.swStr) { if (pivot(h, q, S.swStr, 1)) { addLvl(his, h[q], i); rawH.push({ px: h[q], bar: q }); } if (pivot(l, q, S.swStr, -1)) { addLvl(los, l[q], i); rawL.push({ px: l[q], bar: q }); } }
    prune(his, i); prune(los, i); prune(rawH, i); prune(rawL, i);
    const sa0 = na(sa) ? 0 : sa;
    const swept = (a, lv, e, side) => (e - lv) * side > 0 && (c[i] - lv) * side < sa0 || a.some(x => (e - x.px) * side > 0 && (c[i] - x.px) * side < sa0);
    const sweepS = !S.fSweep || swept(his, pdh, hi10[i], 1), sweepL = !S.fSweep || swept(los, pdl, lo10[i], -1);
    const volOk = !S.volOn || sVol === 0 && S.volL || sVol === 1 && S.volM || sVol === 2 && S.volH;
    const adF = !S.fAdx || sx <= S.adxMax, adC = !S.cAdx || cAdx[i] >= S.adxMin;
    const oteS = !S.oteOn || c[i] >= rLo[i] + S.oteTh * (rHi[i] - rLo[i]), oteL = !S.oteOn || c[i] <= rHi[i] - S.oteTh * (rHi[i] - rLo[i]);
    const rS_ = !S.fRsi || sr >= S.rsiOb, rL_ = !S.fRsi || sr <= S.rsiOs;
    const fB = volOk && adF && sa > 0;
    const body = !S.cBody || Math.abs(c[i] - o[i]) >= S.minBody * cAtr[i], near = Math.abs(c[i] - eF[i]) <= S.maxDist * cAtr[i];
    const hl2 = i ? (h[i - 1] + l[i - 1]) / 2 : NA;
    const pbL = i > 0 && loP[i - 1] <= eF[i - 1], pbS = i > 0 && hiP[i - 1] >= eF[i - 1];
    const cB = (volOk || na(sVol)) && adC && i >= 110;
    const hk = hi_ ? hi_[i] : -1;
    const htL = !S.cHtf || hk >= 0 && ctx.htf.c[hk] > hE[hk], htS = !S.cHtf || hk >= 0 && ctx.htf.c[hk] < hE[hk];
    const gL = !S.cGc || c[i] > gc.mid[i], gS = !S.cGc || c[i] < gc.mid[i];
    const rsL = !S.cRsi || rD[i] > 0 && rMin[i] <= 0, rsS = !S.cRsi || rD[i] < 0 && rMax[i] >= 0;
    // optional site filters
    let xL = true, xS = true;
    if (S.xEma) { xL = xL && eF[i] > eS[i]; xS = xS && eF[i] < eS[i]; }
    if (S.xSlope) { xL = xL && i > 2 && eF[i] > eF[i - 3]; xS = xS && i > 2 && eF[i] < eF[i - 3]; }
    if (S.xVwap) { xL = xL && c[i] > vw[i]; xS = xS && c[i] < vw[i]; }
    if (S.xBias) { xL = xL && i > 0 && gc.mid[i] > gc.mid[i - 1]; xS = xS && i > 0 && gc.mid[i] < gc.mid[i - 1]; }
    if (S.sessOn) { const s = sessionOf(t[i]); if (!(s === 'asia' ? S.sAsia : s === 'london' ? S.sLondon : s === 'ny' ? S.sNy : S.sClose)) xL = xS = false; }
    let blk = false;
    if (S.newsOn && news.length) { while (nw < news.length && news[nw] < t[i] - S.newsMin * 60) nw++; if (nw < news.length && Math.abs(news[nw] - t[i]) <= S.newsMin * 60) { blk = true; xL = xS = false; } }
    const fadeS = fB && rU >= S.runN && sweepS && rS_ && oteS && xS, fadeL = fB && rDn >= S.runN && sweepL && rL_ && oteL && xL;
    const conL = cB && eF[i] > eS[i] && c[i] > eF[i] && c[i] > o[i] && c[i] > hl2 && pbL && near && body && rsL && htL && gL && xL;
    const conS = cB && eF[i] < eS[i] && c[i] < eF[i] && c[i] < o[i] && c[i] < hl2 && pbS && near && body && rsS && htS && gS && xS;
    const go = !(t[i] < ctx.from); // no entries before the signal timeframe has data
    const fs = !go ? 0 : fadeL ? 1 : fadeS ? -1 : 0, cs = !go ? 0 : conL ? 1 : conS ? -1 : 0;
    fSigs[i] = fs; cSigs[i] = cs;
    const td = nyDate(t[i] + eodShift).getUTCDate(), eod = day !== null && td !== day; day = td;
    const manual = S.armFlat && t[i] >= S.flatTime && (i ? t[i - 1] : t[i]) < S.flatTime;
    step(main, S.fadeOn ? fs : 0, S.contOn ? cs : 0, eod, manual, true, i, sa, rU, rDn);
    step(vF, fs, 0, eod, manual, false, i, sa, rU, rDn);
    step(vC, 0, cs, eod, manual, false, i, sa, rU, rDn);
    if (eod) today = newStat();
    if (i === N - 1) snap = { rU, rDn, sa, sx, sr, sVol, vr, volOk, pdh, pdl, sweepS, sweepL, oteS, oteL, rS_, rL_, adF, adC, body, near, hl2, pbL, pbS, htL, htS, gL, gS, rsL, rsS, warm: i >= 110, blk, xL, xS, fs, cs };
  }
  if (main.dir) { const tr = main.trade, i = N - 1; Object.assign(tr, { exit: c[i], xi: i, xt: t[i], peak: main.peak, pk: peakR(main), real: (c[i] - main.entry) * main.dir / main.risk, floor: main.floor, flat: false, win: false, why: 'Open', guide: main.guide }); }
  return { S, bars: b, trades, total, today, main, vFade: vF, vCont: vC, snap, levels: { his, los }, fSigs, cSigs, series: { eF, eS, cAtr, sAtr: sA, adx: cAdx, plus: cDmi.plus, minus: cDmi.minus, rsi: rC, rsiMa: rMa, gMid: gc.mid, gHi: gc.hi, gLo: gc.lo, vwap: vw, rHi, rLo } };
}
/** Pivot at q with n bars each side. Ties: equal to the left is allowed, equal to the right is not. */
export function pivot(x, q, n, s) {
  if (q < n || q + n >= x.length) return false;
  const v = x[q];
  for (let k = 1; k <= n; k++) if ((x[q - k] - v) * s > 0 || (x[q + k] - v) * s >= 0) return false;
  return true;
}
/** Session VWAP, resets at 18:00 NY */
export function vwap(b) {
  const r = new Float64Array(b.t.length).fill(NA); let s = -1, pv = 0, vv = 0;
  for (let i = 0; i < r.length; i++) { const k = sessionStart(b.t[i]); if (k !== s) { s = k; pv = vv = 0; } const v = b.v[i] || 0; pv += (b.h[i] + b.l[i] + b.c[i]) / 3 * v; vv += v; r[i] = vv ? pv / vv : i && sessionStart(b.t[i - 1]) === s ? r[i - 1] : NA; }
  return r;
}
/** Drop the bar that is still forming at time `now` */
export function completed(b, tf, now) {
  const n = b.t.length; if (!n) return b;
  const len = tf === 'D' ? 82800 : tf === 'W' ? 5 * 86400 : +tf * 60;
  return b.t[n - 1] + len > now ? sliceBars(b, 0, n - 1) : b;
}
/** Everything run() needs for one timeframe, made from 1-minute candles */
export function context(m1, set, daily) {
  const S = { ...DEFAULTS, ...set };
  return { sig: S.useTf ? aggregate(m1, S.sigTf) : null, htf: S.cHtf ? aggregate(m1, S.htf) : null, daily: daily || aggregate(m1, 'D') };
}
