// Background thread for parameter searches, so the page stays responsive.
import { run, context, completed, sliceBars } from './engine.js';
import { perf } from './analytics.js';
let stop = false;
onmessage = async ({ data: d }) => {
  if (d.stop) { stop = true; return; } stop = false; const ctx = new Map(), { bars, m1, daily, now, from, news } = d.p;
  const go = S => { const k = `${S.sigTf}|${S.cHtf && S.htf}`; if (!ctx.has(k)) { const c = context(m1, S, daily); c.sig = completed(c.sig, S.sigTf, now); ctx.set(k, c); } return run(bars, { ...ctx.get(k), from }, S, news).trades.filter(x => !x.open); };
  const P = T => { const r = perf(T, d.costs, d.start); return { n: r.n, net: r.net, pf: r.pf, wr: r.wr, dd: r.maxDD, exp: r.exp, sharpe: r.sharpe }; };
  for (let i = 0; i < d.jobs.length && !stop; i++) {
    const T = go({ ...d.base, ...d.jobs[i] }), out = { i, set: d.jobs[i] };
    if (d.cuts) { const [a, b] = d.cuts; out.train = P(T.filter(x => x.et < a)); out.val = P(T.filter(x => x.et >= a && x.et < b)); out.test = P(T.filter(x => x.et >= b)); const q = (b - bars.t[0]) / 4, parts = [0, 1, 2, 3].map(k => P(T.filter(x => x.et >= bars.t[0] + k * q && x.et < bars.t[0] + (k + 1) * q)).net); out.stab = parts.filter(x => x > 0).length; } else out.all = P(T);
    postMessage(out); if (i % 4 === 3) await new Promise(r => setTimeout(r));
  }
  postMessage({ done: true, stopped: stop });
};
