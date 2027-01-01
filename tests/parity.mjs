// Runs the REAL pine/cont-fade-algo.pine in PineTS (an independent Pine runtime) and compares it with js/engine.js bar by bar.
import fs from 'node:fs';
import { PineTS } from 'pinets';
import { aggregate, run, DEFAULTS } from '../js/engine.js';
import { synth } from './synth.js';
const src = fs.readFileSync(new URL('../pine/cont-fade-algo.pine', import.meta.url), 'utf8');
const probes = { n: 'total.n', wins: 'total.wins', losses: 'total.losses', t1: 'total.t1', winSum: 'total.winSum', realUp: 'total.realUp', realDn: 'total.realDn', reach: 'total.reach', slLost: 'total.slLost', dir: 'main.dir', entry: 'nz(main.entry)', risk: 'nz(main.risk)', floor: 'nz(main.floor)', fSig: 'fSig', cSig: 'cSig', eF: 'nz(eF)', atr: 'nz(cAtr)', adx: 'nz(cAdxV)', gMid: 'nz(gMid)', sAtr: 'nz(sAtr)', sAdx: 'nz(sAdx)' };
const daysN = +(process.argv[2] || 6), m1 = synth(daysN), daily = aggregate(m1, 'D');
const kl = (b, len) => b.t.map((t, i) => ({ openTime: t * 1000, closeTime: (t + len) * 1000 - 1, open: b.o[i], high: b.h[i], low: b.l[i], close: b.c[i], volume: b.v[i] }));
const provider = { getMarketData: async (_, tf, lim, a, z) => { const k = tf === 'D' || tf === '1D' ? 'D' : String(tf); let r = kl(aggregate(m1, k), k === 'D' ? 82800 : +k * 60); if (a) r = r.filter(x => x.openTime >= a); if (z) r = r.filter(x => x.openTime <= z); return r; }, getSymbolInfo: async () => ({ ticker: 'NQ1!', tickerid: 'CME_MINI:NQ1!', prefix: 'CME_MINI', type: 'futures', timezone: 'America/Chicago', session: '24x7', mintick: 0.25, minmove: 1, pricescale: 4, pointvalue: 20, currency: 'USD' }), configure() {} };
const set2pine = (s, o) => { for (const [k, v] of Object.entries(o)) { const re = new RegExp(`^(\\w+\\s+${k}\\s*= input\\.\\w+\\()([^,]+)`, 'm'); if (!re.test(s)) throw Error('no input ' + k); s = s.replace(re, (_, a) => a + (typeof v === 'string' ? `"${v}"` : v)); } return s; };
const cases = [['fade default', {}], ['continuation', { fadeOn: false, contOn: true }], ['both', { contOn: true }], ['all filters', { contOn: true, fSweep: true, oteOn: true, cRsi: true, cHtf: true, fWide: true, pauseOn: true }], ['target exits', { contOn: true, runner: false }], ['staged', { exitMd: 'Staged Ratchet' }], ['fixed pts', { slAtr: false, slPts: 12 }], ['gauss lag+fast', { fadeOn: false, contOn: true, gLag: true, gFast: true }]];
let bad = 0; const report = [];
for (const tf of (process.argv[3] || '3,5,15').split(',')) for (const [name, set0] of cases) {
  // PineTS lines up a LOWER signal timeframe differently from TradingView, so above 7m compare with a 30m signal
  const set = +tf > 7 ? { ...set0, sigTf: '30' } : set0;
  const b = aggregate(m1, tf), code = set2pine(src, set) + '\n' + Object.entries(probes).map(([k, v]) => `plot(${v}, "p_${k}")`).join('\n') + '\n';
  const p = new PineTS(provider, 'CME_MINI:NQ1!', tf, b.t.length, m1.t[0] * 1000, (m1.t.at(-1) + 60) * 1000);
  const { plots } = await p.run(code), P = k => plots['p_' + k].data.map(x => x.value), n = P('n').length;
  if (n !== b.t.length) { console.log('bar count differs', n, b.t.length); bad++; continue; }
  const r = run(b, { sig: aggregate(m1, set.sigTf || '7'), htf: aggregate(m1, DEFAULTS.htf), daily }, set), e = r.total, last = k => P(k).at(-1);
  const diffs = []; for (const k of ['n', 'wins', 'losses', 't1', 'winSum', 'realUp', 'realDn', 'reach', 'slLost']) if (Math.abs(last(k) - e[k]) > 1e-6 * Math.max(1, Math.abs(e[k]))) diffs.push(`${k} pine ${(+last(k)).toFixed(4)} js ${e[k].toFixed(4)}`);
  const firstDiff = (k, a, tol = 1e-6) => { const q = P(k); for (let i = 110; i < n; i++) if (Math.abs(q[i] - (a[i] || 0)) > tol) return `${k} first differs at bar ${i}: pine ${q[i]} js ${a[i]}`; };
  for (const [k, a] of [['fSig', r.fSigs], ['cSig', r.cSigs], ['eF', r.series.eF], ['atr', r.series.cAtr], ['adx', r.series.adx], ['gMid', r.series.gMid], ['sAtr', r.series.sAtr]]) { const x = firstDiff(k, a); if (x) diffs.push(x); }
  if (diffs.length) bad++;
  const line = `${diffs.length ? 'FAIL' : 'ok  '} ${tf}m ${name}: ${n} bars, ${e.n} trades, ${e.wins} wins`; console.log(line); diffs.forEach(x => console.log('      ' + x)); report.push(line);
}
console.log(bad ? `${bad} FAILED` : 'ALL PARITY CASES MATCH'); process.exit(bad ? 1 : 0);
