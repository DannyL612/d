import { createChart, CandlestickSeries, HistogramSeries, LineSeries, CrosshairMode } from '../vendor/lightweight-charts.mjs';
import { bars, engine, db } from './data.js';
import { sliceBars, lowerBound, TFS } from './engine.js';
import { structure, fvgs, srLevels, keyLevels } from './analytics.js';
import { nyWall, sessionStart, sessionOf, nyHour } from './time.js';
import { store, save, OVERLAYS, listeners } from './store.js';
import { h, put, sel, btn, sw, toast, download, dialog, num, field, inp } from './ui.js';
const css = k => getComputedStyle(document.documentElement).getPropertyValue('--' + k).trim();
const al = (hex, a) => { const m = hex.match(/^#([\da-f]{6})$/i); return m ? hex + Math.round(a * 255).toString(16).padStart(2, '0') : hex; };
const MAX = 5000;

/** An interactive chart with your indicator on it. o: {tf, height, mini, onTf} */
export function priceChart(o) {
  let tf = o.tf, cut = null, off = 0, B, r, shapes = [], tops = [], tool = null, pend = null, hover = null, dead = false, vis0 = true;
  const host = h('div.lw'), legend = h('div.leg'), root = h('div.chart' + (o.mini ? '.mini' : ''), { style: `height:${o.height}px` }, host, legend);
  const chart = createChart(host, { autoSize: true, layout: { attributionLogo: !o.mini, background: { color: 'transparent' }, fontFamily: 'inherit' }, crosshair: { mode: CrosshairMode.Normal }, timeScale: { timeVisible: true, secondsVisible: false, rightOffset: 14, borderVisible: false }, rightPriceScale: { borderVisible: false }, handleScale: !o.mini || { mouseWheel: false }, handleScroll: !o.mini || { mouseWheel: false, vertTouchDrag: false } });
  const candle = chart.addSeries(CandlestickSeries, { priceFormat: { type: 'price', precision: 2, minMove: 0.25 } }), vol = chart.addSeries(HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
  chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
  const ln = (w = 1, st = 0) => chart.addSeries(LineSeries, { lineWidth: w, lineStyle: st, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
  const L = { eF: ln(2), eS: ln(1), vwap: ln(1, 2), gMid: ln(2), gHi: ln(1), gLo: ln(1) };
  const X = i => chart.timeScale().logicalToCoordinate(i - off), Y = p => candle.priceToCoordinate(p);
  // one canvas layer under the candles (zones) and one above (labels)
  const layer = (z, list) => ({ zOrder: () => z, renderer: () => ({ draw: t => t.useMediaCoordinateSpace(({ context: c, mediaSize: m }) => { const vr = chart.timeScale().getVisibleLogicalRange(); if (!vr) return; c.font = `600 ${o.mini ? 10 : 11}px ${getComputedStyle(root).fontFamily}`; const taken = []; for (const q of list()) { if (q.b != null && (q.b - off < vr.from - 2 || q.a - off > vr.to + 2)) continue; paint(c, m, q, taken); } }) }) });
  function paint(c, m, q, taken) {
    const x1 = q.a == null ? 0 : X(q.a), x2 = q.b == null ? m.width : X(q.b), y1 = Y(q.p), y2 = q.p2 == null ? y1 : Y(q.p2); if (x1 == null || x2 == null || y1 == null || y2 == null) return;
    if (q.k === 'rect') { const y = Math.min(y1, y2), H = Math.max(1, Math.abs(y2 - y1)), W = Math.max(2, x2 - x1); c.fillStyle = q.f; c.fillRect(x1, y, W, H); if (q.s) { c.strokeStyle = q.s; c.lineWidth = 1; c.strokeRect(x1 + 0.5, y + 0.5, W, H); } }
    else if (q.k === 'band') { c.fillStyle = q.f; c.fillRect(x1, 0, Math.max(1, x2 - x1), m.height); }
    else if (q.k === 'line') { c.strokeStyle = q.s; c.lineWidth = q.w || 1; c.setLineDash(q.d || []); c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); c.setLineDash([]); }
    if (q.t) { const w = c.measureText(q.t).width + 10, hh = 17; let x = q.al === 'r' ? m.width - w - 2 : q.al === 'e' ? Math.min(x2 + 3, m.width - w - 2) : q.al === 'm' ? (x1 + x2) / 2 - w / 2 : x1 - (q.al === 'c' ? w / 2 : 0), y = y1 + (q.dy || 0) - hh / 2; if (q.hide && taken.some(k => x < k[0] + k[2] && x + w > k[0] && y < k[1] + hh && y + hh > k[1])) return; taken.push([x, y, w]); if (q.bg) { c.fillStyle = q.bg; c.beginPath(); c.roundRect(x, y, w, hh, 2); c.fill(); } c.fillStyle = q.c || '#fff'; c.textBaseline = 'middle'; c.fillText(q.t, x + 5, y + hh / 2 + 0.5); }
  }
  const views = [layer('bottom', () => shapes), layer('top', () => tops)]; let req; candle.attachPrimitive({ attached: p => { req = p.requestUpdate; }, updateAllViews() {}, paneViews: () => views });

  function theme() {
    const C = store.colors, up = C.up || css('up'), dn = C.dn || css('dn'); host.style.setProperty('--x', '');
    chart.applyOptions({ layout: { textColor: css('mu'), fontSize: 11 }, grid: { vertLines: { color: css('grid') }, horzLines: { color: css('grid') } } });
    candle.applyOptions({ upColor: up, downColor: dn, borderUpColor: up, borderDownColor: dn, wickUpColor: up, wickDownColor: dn });
    L.eF.applyOptions({ color: C.eF || css('ac') }); L.eS.applyOptions({ color: C.eS || css('pu') }); L.vwap.applyOptions({ color: C.vwap || '#F5B84B' }); return { up, dn, ac: css('ac'), pu: css('pu'), mu: css('mu'), tx: css('tx') };
  }
  function draw(fit) {
    if (dead) return; const c = theme(), V = store.ov, full = bars(tf, cut == null), E = tf === 'W' ? null : engine(tf), n = cut == null ? full.t.length : Math.min(cut, full.t.length); off = Math.max(0, n - MAX); B = off || n < full.t.length ? sliceBars(full, off, n) : full; r = E;
    if (!B.t.length) { put(legend, 'Waiting for market data'); return; }
    const T = B.t.map(t => tf === 'D' || tf === 'W' ? nyWall(t) + 21600 : nyWall(t));
    candle.setData(T.map((t, i) => ({ time: t, open: B.o[i], high: B.h[i], low: B.l[i], close: B.c[i] })));
    vol.setData(V.volume ? T.map((t, i) => ({ time: t, value: B.v[i], color: al(B.c[i] >= B.o[i] ? c.up : c.dn, 0.35) })) : []);
    const ser = (k, a, on, col) => L[k].setData(on && a ? T.map((t, i) => { const v = a[i + off]; return v === v && v != null ? { time: t, value: v, ...(col ? { color: col(i + off) } : {}) } : { time: t }; }) : []);
    const S = E?.series, g = S?.gMid, gc = i => i && g[i] < g[i - 1] ? c.dn : c.up, gl = i => al(gc(i), 0.45); ser('eF', S?.eF, V.ema); ser('eS', S?.eS, V.ema); ser('vwap', S?.vwap, V.vwap && tf !== 'D'); ser('gMid', g, V.gauss, gc); ser('gHi', S?.gHi, V.gauss, gl); ser('gLo', S?.gLo, V.gauss, gl);
    shapes = []; tops = []; const N = off + B.t.length, last = N - 1, at = t => off + lowerBound(B.t, t + 1) - 1;
    if (V.sess && tf !== 'D' && tf !== 'W' && +tf <= 60) { const col = { asia: al('#9B72FF', 0.05), london: al('#438BFF', 0.06), ny: al('#00D995', 0.05), close: 'transparent' }; let a = off, k = sessionOf(B.t[0]); for (let i = off + 1; i <= N; i++) { const q = i < N ? sessionOf(B.t[i - off]) : ''; if (q !== k) { shapes.push({ k: 'band', a: a - 0.5, b: i - 0.5, f: col[k], p: B.c[0] }); a = i; k = q; } } }
    if (E) {
      const trs = E.trades.filter(x => x.xi >= off && x.ei < N);
      for (const x of trs) { const open = x.open || x.xi >= N, d = x.dir, z = open ? last + 1 : x.xi, far = d * (x.peak - x.tp) > 0 && !open ? x.peak : x.tp;
        if (V.trades) { shapes.push({ k: 'rect', a: x.ei, b: z, p: x.entry, p2: x.stop, f: al(c.dn, 0.13), s: al(c.dn, 0.5) }, { k: 'rect', a: x.ei, b: z, p: x.entry, p2: far, f: al(c.up, 0.11), s: al(c.up, 0.45) }); if (!open) shapes.push({ k: 'line', a: x.ei, b: x.xi, p: x.entry, p2: x.exit, s: al(c.tx, 0.45), d: [3, 3] }); }
        if (V.labels) { const q = B.l[x.ei - off]; tops.push({ k: 't', a: x.ei, b: x.ei, p: d > 0 ? q : B.h[x.ei - off], dy: d * 16, t: (d > 0 ? '▲ ' : '▼ ') + (o.mini ? '' : (x.fade ? 'Fade ' : 'Cont ')) + (d > 0 ? 'LONG' : 'SHORT'), al: 'c', bg: d > 0 ? '#0B7F5B' : '#B3303F', hide: true }); if (!open) tops.push({ k: 't', a: x.xi, b: x.xi, p: x.exit, al: 'e', t: x.flat ? 'Flat ' + num(x.real, 1) + 'R' : (x.real > 0 ? '+' : '') + num(x.real, 2) + 'R', bg: x.flat ? '#4A5568' : x.real > 0 ? '#0B7F5B' : '#B3303F', hide: true }); } }
      const m = E.main; if (V.active && m.dir && cut == null) { const x = E.trades.at(-1), q = (p, t, s, w = 1, dd) => { shapes.push({ k: 'line', a: m.bar, b: last + 12, p, s, w, d: dd }); tops.push({ k: 't', a: last, b: last + 12, p, al: 'e', t, bg: al(s, 0.9), c: '#fff', hide: true }); }; q(m.entry, 'Entry ' + num(m.entry), '#5B6B80', 1, [4, 3]); q(m.floor, (m.floor === m.stop ? 'Stop ' : 'Trail ') + num(m.floor), '#B3303F', 2); q(x.tp, `TP1 ${E.S.r2}R`, '#0B7F5B'); q(m.entry + m.dir * E.S.r1 * m.risk, E.S.r1 + 'R', '#4A6A60'); if (m.guide === m.guide) q(m.guide, m.guideHit ? 'Guide hit' : 'Guide', '#A23BC4', 1, [2, 2]); }
      if (V.ote && E.snap) { const H = E.series.rHi[last], W = E.series.rLo[last], k = E.S.oteTh; if (H === H) shapes.push({ k: 'rect', a: last - 49, b: last + 8, p: W + k * (H - W), p2: H, f: al(c.dn, 0.09), t: 'OTE short', c: c.dn }, { k: 'rect', a: last - 49, b: last + 8, p: H - k * (H - W), p2: W, f: al(c.up, 0.09), t: 'OTE long', c: c.up }); }
      if (V.liq) for (const [a, s, n2] of [[E.levels.his, c.dn, 'EQH'], [E.levels.los, c.up, 'EQL']]) for (const x of a) if (x.eq) shapes.push({ k: 'line', a: x.bar, b: last + 6, p: x.px, s, d: [6, 3] }), tops.push({ k: 't', a: last, b: last + 6, p: x.px, al: 'e', t: n2, c: s, hide: true });
    }
    if (V.prev || V.on) { let j = db.m1.t.length; if (cut != null) j = lowerBound(db.m1.t, full.t[n - 1] + 60); const K = keyLevels(j < db.m1.t.length ? sliceBars(db.m1, Math.max(0, j - 4000), j) : db.m1), lv = (p, t, s) => { if (isFinite(p)) { shapes.push({ k: 'line', a: at(K.start), b: last + 10, p, s, d: [5, 4] }); tops.push({ k: 't', a: last, b: last + 10, p, al: 'e', t, c: s, hide: true }); } }; if (V.prev) { lv(K.pdH, 'PDH', '#F5B84B'); lv(K.pdL, 'PDL', '#F5B84B'); } if (V.on) { lv(K.onH, 'ONH', c.pu); lv(K.onL, 'ONL', c.pu); } }
    if (V.sr) for (const x of srLevels(B)) { shapes.push({ k: 'line', p: x.px, s: al(c.mu, 0.6), w: Math.min(3, x.n - 1) }); tops.push({ k: 't', p: x.px, al: 'r', t: `S/R ${x.n}x`, c: c.mu, hide: true }); }
    if (V.fvg) for (const x of fvgs(B)) if (x.z == null || B.t.length - x.z < 120) shapes.push({ k: 'rect', a: x.a + off, b: x.z == null ? last + 4 : x.z + off, p: x.lo, p2: x.hi, f: al(x.dir > 0 ? c.ac : c.pu, x.z == null ? 0.2 : 0.07) });
    if (V.bos) for (const x of structure(B).ev) { const s = x.dir > 0 ? c.up : c.dn; shapes.push({ k: 'line', a: x.a + off, b: x.z + off, p: x.px, s }); tops.push({ k: 't', a: x.a + off, b: x.z + off, p: x.px, dy: x.dir > 0 ? -9 : 9, al: 'm', t: x.kind, c: s, hide: true }); }
    user(c, at); leg(B.t.length - 1); if (fit || vis0) frame(); req?.();
  }
  function frame() { if (!root.clientWidth || !B?.t.length) return; vis0 = false; { const w = o.mini ? 60 : Math.max(50, Math.min(140, (root.clientWidth || 900) / 8)); chart.timeScale().setVisibleLogicalRange({ from: B.t.length - w, to: B.t.length + (o.mini ? 4 : 14) }); candle.priceScale().applyOptions({ autoScale: true }); } }
  const ro = new ResizeObserver(() => { if (vis0 && root.clientWidth) requestAnimationFrame(() => !dead && frame()); }); ro.observe(root);
  // ───── your own drawings, kept by time and price so they show on every timeframe
  const base = { n: 0, m: 0 }; function user(c, at) { base.n = shapes.length; base.m = tops.length; const ix = t => t > B.t.at(-1) ? off + B.t.length - 1 + (t - B.t.at(-1)) / step() : at(t); for (const d of [...store.draws, ...(pend?.p2 != null ? [pend] : [])]) { const s = d.c || '#F1F5F9', a = ix(d.t1), b = d.t2 == null ? 0 : ix(d.t2), [l, rr] = a < b ? [a, b] : [b, a]; if (d.k === 'h') { shapes.push({ k: 'line', p: d.p1, s, w: 1.5 }); tops.push({ k: 't', p: d.p1, al: 'r', t: num(d.p1), bg: '#2B3648' }); } else if (d.k === 'line') shapes.push({ k: 'line', a, b, p: d.p1, p2: d.p2, s, w: 1.8 }); else if (d.k === 'rect') shapes.push({ k: 'rect', a: l, b: rr, p: d.p1, p2: d.p2, f: al('#438BFF', 0.14), s: '#438BFF' }); else if (d.k === 'fib') for (const f of [0, 0.236, 0.382, 0.5, 0.618, 0.705, 0.786, 1]) { const p = d.p2 + (d.p1 - d.p2) * f; shapes.push({ k: 'line', a: l, b: rr + 8, p, s: f === 0.705 ? '#F5B84B' : al('#8492A6', 0.8) }); tops.push({ k: 't', a: rr, b: rr + 8, p, al: 'e', t: `${f} ${num(p)}`, c: '#8492A6' }); } } }
  const step = () => tf === 'D' ? 86400 : tf === 'W' ? 604800 : +tf * 60, redraw = () => { shapes.length = base.n; tops.length = base.m; user(null, t => off + lowerBound(B.t, t + 1) - 1); req?.(); };
  const pos = p => { const i = chart.timeScale().coordinateToLogical(p.point.x), price = candle.coordinateToPrice(p.point.y); if (i == null || price == null) return null; const n = B.t.length - 1, t = i > n ? B.t[n] + (i - n) * step() : B.t[Math.max(0, i)]; return { t, p: Math.round(price * 4) / 4 }; };
  // own pointer handling: the chart library drops a second click that comes within half a second
  let dn = null; host.addEventListener('pointerdown', e => { dn = [e.clientX, e.clientY]; }, true);
  host.addEventListener('pointerup', e => { if (!tool || !dn || Math.hypot(e.clientX - dn[0], e.clientY - dn[1]) > 6) return; const b = host.getBoundingClientRect(), pt = { x: e.clientX - b.left, y: e.clientY - b.top }, q = pos({ point: pt }); if (!q || pt.x > chart.timeScale().width()) return;
    if (tool === 'erase') { let bi = -1, bd = 14; store.draws.forEach((d, i) => { for (const pr of [d.p1, d.p2]) if (pr != null) { const k = Math.abs(Y(pr) - pt.y); if (k < bd) { bd = k; bi = i; } } }); if (bi >= 0) { store.draws.splice(bi, 1); save(); redraw(); } else toast('Click on a drawing to erase it'); return; }
    if (tool === 'h') { store.draws.push({ k: 'h', t1: q.t, p1: q.p }); save(); setTool(null); redraw(); } else if (!pend) pend = { k: tool, t1: q.t, p1: q.p, t2: q.t, p2: q.p }; else { Object.assign(pend, { t2: q.t, p2: q.p }); store.draws.push(pend); pend = null; save(); setTool(null); redraw(); } }, true);
  chart.subscribeCrosshairMove(p => { if (pend && p.point) { const q = pos(p); if (q) { pend.t2 = q.t; pend.p2 = q.p; redraw(); } } const i = p.logical; leg(i == null || i < 0 || i >= B?.t.length ? B?.t.length - 1 : i); });
  let tb = null; function setTool(k) { tool = tool === k ? null : k; pend = null; host.classList.toggle('draw', !!tool); tb?.querySelectorAll('[data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === tool)); }
  function leg(i) { if (i === hover && legend.childNodes.length) { /* same bar, values may still have changed */ } hover = i; if (!B || i == null || i < 0) return; const ch = i ? B.c[i] - B.c[i - 1] : 0, c = B.c[i] >= B.o[i] ? 'up' : 'dn', q = (k, v) => h('span', k, h('b.' + c, num(v))); put(legend, h('strong', `NQ ${TFS.find(x => x[0] === tf)[1]}`), q('O', B.o[i]), q('H', B.h[i]), q('L', B.l[i]), q('C', B.c[i]), h('span.' + (ch >= 0 ? 'up' : 'dn'), `${ch >= 0 ? '+' : ''}${num(ch)}`), !o.mini && h('span', 'Vol', h('b', num(B.v[i], 0))), cut != null && h('span.badge.am', 'Replay')); }
  const onS = w => { if (w === 'ov' || w === 'strat' || w === 'all' || w === 'theme') draw(); }; listeners.add(onS);
  const api = {
    el: root, chart, draw, get tf() { return tf; }, setTf(x) { tf = x; cut = null; vis0 = true; draw(true); o.onTf?.(x); }, replay(i) { cut = i; draw(); if (i != null) chart.timeScale().scrollToPosition(8, false); }, get n() { return bars(tf).t.length; }, get cut() { return cut; }, indexAt: t => lowerBound(bars(tf).t, t + 1),
    goTo(i) { chart.timeScale().setVisibleLogicalRange({ from: i - off - 60, to: i - off + 30 }); }, destroy() { dead = true; listeners.delete(onS); ro.disconnect(); chart.remove(); },
    shot() { const a = chart.takeScreenshot(true, false), c = document.createElement('canvas'); c.width = a.width; c.height = a.height; const x = c.getContext('2d'); x.fillStyle = css('bg'); x.fillRect(0, 0, c.width, c.height); x.drawImage(a, 0, 0); c.toBlob(b => download(`NQ-${tf}-${Date.now()}.png`, b)); },
    toolbar() { const T = (k, t, l) => h('button.btn.ic', { type: 'button', 'data-tool': k, 'aria-pressed': 'false', 'aria-label': l, title: l, onclick: () => setTool(k) }, t); return tb = h('div.tools', T('line', '╱', 'Trend line'), T('h', '―', 'Horizontal line'), T('rect', '▭', 'Rectangle'), T('fib', '≣', 'Fibonacci levels'), T('erase', '⌫', 'Erase one drawing'), btn('Clear', () => { if (!store.draws.length) return toast('No drawings to clear'); dialog('Clear all drawings?', h('p', `This removes ${store.draws.length} drawing(s) from every chart.`), [['Keep them', () => {}], ['Clear', () => { store.draws = []; save(); redraw(); }, '.red']]); })); },
    scale() { const m = { 0: 'Normal', 1: 'Log', 2: 'Percent' }; return [sel(Object.entries(m), 0, v => candle.priceScale().applyOptions({ mode: +v })), btn('Auto scale', () => { candle.priceScale().applyOptions({ autoScale: true }); chart.timeScale().scrollToRealTime(); })]; },
  };
  draw(true); return api;
}
export const overlayPanel = () => h('div.ovs', OVERLAYS.map(([k, n]) => sw(n, store.ov[k], v => { store.ov[k] = v; save('ov'); })));
