import { fmtDate, fmtDT } from './time.js';
/** h('div.card#id', {onclick, ...}, children). Text always goes in as text, never as HTML. */
export function h(tag, a, ...kids) {
  const [, name, rest] = tag.match(/^([\w-]*)(.*)$/), e = document.createElement(name || 'div');
  for (const m of rest.matchAll(/([.#])([\w-]+)/g)) m[1] === '.' ? e.classList.add(m[2]) : e.id = m[2];
  if (a != null && a !== false && (typeof a !== 'object' || a.nodeType || Array.isArray(a))) { kids.unshift(a); a = null; }
  for (const k in a || {}) { const v = a[k]; if (v == null || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'style') e.style.cssText = v; else if (k in e && k !== 'list' && typeof v !== 'string') e[k] = v; else e.setAttribute(k, v === true ? '' : v); }
  add(e, kids); return e;
}
const add = (e, k) => { for (const x of k.flat(9)) if (x != null && x !== false) e.append(x.nodeType ? x : String(x)); };
export const put = (e, ...k) => { e.textContent = ''; add(e, k); return e; };
const NS = 'http://www.w3.org/2000/svg';
export function s(tag, a = {}, ...k) { const e = document.createElementNS(NS, tag); for (const x in a) e.setAttribute(x, a[x]); for (const c of k.flat()) if (c != null) e.append(c.nodeType ? c : String(c)); return e; }
// numbers
const bad = x => x == null || x !== x || !isFinite(x);
export const num = (x, d = 2) => bad(x) ? x === Infinity ? '∞' : '–' : x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
export const sgn = (x, d = 2) => bad(x) ? '–' : (x > 0 ? '+' : x < 0 ? '−' : '') + num(Math.abs(x), d);
export const pct = (x, d = 1) => bad(x) ? '–' : num(x * 100, d) + '%';
export const usd = (x, d = 0) => bad(x) ? '–' : (x < 0 ? '−$' : '$') + num(Math.abs(x), d);
export const tone = x => bad(x) || !x ? '' : x > 0 ? 'up' : 'dn';
export const dur = sec => { sec = Math.max(0, Math.round(sec)); const d = sec / 86400 | 0, H = sec % 86400 / 3600 | 0, m = sec % 3600 / 60 | 0; return d ? `${d}d ${H}h` : H ? `${H}h ${m}m` : `${m}m`; };
// blocks
export const card = (title, body, o = {}) => h('section.card' + (o.c || ''), { id: o.id }, title && h('header', h('h3', title), o.tip && tip(o.tip), h('span.sp'), o.right), h('div.cb', body));
export const tip = t => h('button.tip', { type: 'button', 'aria-label': t, 'data-tip': t }, '?');
export const kv = rows => h('dl.kv', rows.filter(Boolean).map(([k, v, c, t]) => h('div', h('dt', k, t && tip(t)), h('dd' + (c ? '.' + c : ''), v))));
export const stat = (k, v, c, sub, t) => h('div.stat', h('span', k, t && tip(t)), h('b' + (c ? '.' + c : ''), v), sub && h('small', sub));
export const badge = (t, c = '') => h('span.badge' + (c ? '.' + c : ''), t);
export const dirBadge = x => badge(x, x === 'LONG' ? 'up.dir' : x === 'SHORT' ? 'dn.dir' : '');
export const bar = (p, c = 'ac') => h('div.bar', { role: 'progressbar', 'aria-valuenow': Math.round(p * 100) }, h('i.' + c, { style: `width:${Math.max(0, Math.min(1, p)) * 100}%` }));
export const empty = (t, sub) => h('div.empty', h('b', t), sub && h('p', sub));
export const btn = (t, f, c = '', o = {}) => h('button.btn' + c, { type: 'button', onclick: f, ...o }, t);
export const note = (...t) => h('p.note', t);
let ids = 0;
export function field(label, el, t) { const i = el.id || (el.id = 'f' + ++ids); return h('div.field', h('label', { for: i }, label, t && tip(t)), el); }
export const sel = (opts, v, f) => { const e = h('select', { onchange: () => f(e.value) }, opts.map(o => { const [k, n] = Array.isArray(o) ? o : [o, o]; return h('option', { value: k, selected: String(k) === String(v) }, n); })); return e; };
export const inp = (v, f, o = {}) => { const e = h('input', { type: 'number', step: 'any', ...o, onchange: () => { if (e.type !== 'number') return f(e.value); let x = +e.value; if (e.value === '' || x !== x) { e.value = v; return; } if (o.min != null) x = Math.max(+o.min, x); if (o.max != null) x = Math.min(+o.max, x); e.value = x; v = x; f(x); } }); e.value = v ?? ''; return e; };
export const sw = (label, v, f, t) => { const e = h('input', { type: 'checkbox', role: 'switch', onchange: () => f(e.checked) }); e.checked = !!v; return h('label.sw', e, h('i'), h('span', label), t && tip(t)); };
export const seg = (opts, v, f) => { const e = h('div.seg', { role: 'group' }); const go = x => { [...e.children].forEach((b, i) => b.setAttribute('aria-pressed', String(opts[i][0]) === String(x))); }; e.append(...opts.map(([k, n]) => h('button', { type: 'button', onclick: () => { go(k); f(k); } }, n))); go(v); return e; };
export function table(cols, rows, o = {}) { // cols: [name, row => value|node, {c, sort}]
  let sc = o.sort ?? -1, asc = !!o.asc, page = 1; const body = h('tbody'), more = h('div.more'), per = o.per || 100;
  const draw = () => { let R = rows; if (sc >= 0) { const f = cols[sc][2]?.sort || cols[sc][1]; R = [...rows].sort((a, b) => { const x = f(a), y = f(b), q = x == null || x !== x, w = y == null || y !== y; return q || w ? q - w : (x < y ? -1 : x > y ? 1 : 0) * (asc ? 1 : -1); }); } put(body, R.slice(0, page * per).map(r => h('tr' + (o.click ? '.ck' : ''), { onclick: o.click && (() => o.click(r)), tabindex: o.click ? 0 : null, onkeydown: o.click && (e => { if (e.key === 'Enter') o.click(r); }) }, cols.map(c => h('td' + (c[2]?.c ? '.' + c[2].c : ''), c[1](r)))))); put(more, R.length > page * per && btn(`Show more (${R.length - page * per} left)`, () => { page++; draw(); })); [...hd.children].forEach((e, i) => { e.ariaSort = i === sc ? (asc ? 'ascending' : 'descending') : 'none'; }); };
  const hd = h('tr', cols.map((c, i) => h('th' + (c[2]?.c ? '.' + c[2].c : ''), c[2]?.sort === false ? c[0] : h('button', { type: 'button', onclick: () => { asc = sc === i ? !asc : false; sc = i; draw(); } }, c[0]))));
  draw(); return h('div.tw', h('table', h('thead', hd), body), more);
}
export function toast(t, c = '') { let b = document.getElementById('toasts'); if (!b) document.body.append(b = h('div#toasts', { role: 'status' })); const e = h('div.toast' + (c ? '.' + c : ''), t); b.append(e); setTimeout(() => e.remove(), 6000); }
export function dialog(title, body, acts = []) { const d = h('dialog', h('header', h('h3', title), h('span.sp'), btn('✕', () => d.close(), '.ic', { 'aria-label': 'Close' })), h('div.cb', body), acts.length && h('footer', acts.map(([t, f, c]) => btn(t, () => { if (f() !== false) d.close(); }, c || '')))); d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal(); return d; }
export const download = (name, data, type = 'text/plain') => { const u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type })), a = h('a', { href: u, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000); };
export const csv = (cols, rows) => [cols.map(c => c[0]), ...rows.map(r => cols.map(c => c[1](r)))].map(r => r.map(x => { x = String(x ?? ''); if (/^[=+@]|^-(?![\d.])/.test(x)) x = "'" + x; return /[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; }).join(',')).join('\n');

// ───────── small SVG charts. They redraw on resize and show a readout on hover.
const live = new ResizeObserver(es => { for (const e of es) e.target._d?.(); });
export function plot(draw, H = 160, o = {}) { const g = h('div.plot', { style: `height:${H}px`, role: 'img', 'aria-label': o.label || 'Chart' }); let w0 = 0; g._d = () => { const w = g.clientWidth; if (!w || w === w0) return; w0 = w; put(g, draw(w, g.clientHeight || H)); }; live.observe(g); return g; }
const nice = (a, z, n = 4) => { const d = (z - a) / n || 1, p = 10 ** Math.floor(Math.log10(d)), st = [1, 2, 2.5, 5, 10].find(k => k * p >= d) * p, r = []; for (let x = Math.ceil(a / st) * st; x <= z + 1e-9; x += st) r.push(x); return r; };
/** series: [{p:[{t,v}] | [v], c, fill, w, dash, name}] */
export function line(series, H = 180, o = {}) {
  return plot((w, hh) => {
    const all = series.flatMap(q => q.p.map(x => x.v ?? x)).filter(isFinite); if (all.length < 2) return h('div.empty', 'Not enough data yet');
    let a = Math.min(...all, ...(o.zero ? [0] : [])), z = Math.max(...all, ...(o.zero ? [0] : [])); const pd = (z - a) * 0.06 || 1; a -= pd; z += pd; const L = o.bare ? 0 : 54, B = o.bare ? 0 : 20, W = w - L - 4, Y = v => 4 + (z - v) / (z - a) * (hh - B - 8), tt = o.time && series.every(q => q.p[0]?.t), ta = tt ? Math.min(...series.map(q => q.p[0].t)) : 0, tz = tt ? Math.max(...series.map(q => q.p.at(-1).t)) : 1, X = (i, n, q = series[0]) => L + (tt ? (q.p[i].t - ta) / (tz - ta || 1) : i / Math.max(1, n - 1)) * W, g = s('svg', { width: w, height: hh });
    if (!o.bare) { for (const v of nice(a, z)) g.append(s('line', { x1: L, x2: w, y1: Y(v), y2: Y(v), class: 'gr' }), s('text', { x: L - 6, y: Y(v) + 4, 'text-anchor': 'end' }, (o.f || (x => num(x, 0)))(v))); const P = series[0].p; if (P[0]?.t) for (const k of w > 420 ? [0, 0.33, 0.66, 1] : [0, 1]) { const i = Math.round(k * (P.length - 1)); g.append(s('text', { x: X(i, P.length), y: hh - 4, 'text-anchor': k === 0 ? 'start' : k === 1 ? 'end' : 'middle' }, fmtDate(P[i].t))); } }
    for (const q of series) { const n = q.p.length, pts = q.p.map((x, i) => `${X(i, n, q).toFixed(1)},${Y(x.v ?? x).toFixed(1)}`); if (q.fill) g.append(s('path', { d: `M${X(0, n, q)},${Y(o.zero ? 0 : a)}L${pts.join('L')}L${X(n - 1, n, q)},${Y(o.zero ? 0 : a)}Z`, fill: q.c, opacity: 0.13 })); g.append(s('path', { d: 'M' + pts.join('L'), stroke: q.c, fill: 'none', 'stroke-width': q.w || 1.8, 'stroke-linejoin': 'round', ...(q.dash ? { 'stroke-dasharray': q.dash } : {}) })); }
    if (o.bare) return g; const cr = s('line', { y1: 0, y2: hh - B, class: 'cr', opacity: 0 }), rd = h('div.rd', { hidden: true }), P = series[0].p;
    g.append(cr); g.addEventListener('pointermove', e => { const x = e.clientX - g.getBoundingClientRect().left, i = tt ? P.reduce((b, y, k) => Math.abs(X(k, 0) - x) < Math.abs(X(b, 0) - x) ? k : b, 0) : Math.max(0, Math.min(P.length - 1, Math.round((x - L) / W * (P.length - 1)))); cr.setAttribute('x1', X(i, P.length)); cr.setAttribute('x2', X(i, P.length)); cr.setAttribute('opacity', 1); rd.hidden = false; rd.style.left = Math.min(w - 170, Math.max(0, X(i, P.length) + 8)) + 'px'; put(rd, P[i].t && h('small', fmtDT(P[i].t)), series.map(q => { let y = q.p[Math.round(i / Math.max(1, P.length - 1) * (q.p.length - 1))]; if (tt) y = q.p.filter(z => z.t <= P[i].t).at(-1) || q.p[0]; return h('div', q.name && q.name + ' ', h('b', { style: 'color:' + q.c }, (o.f || (x => num(x, 0)))(y.v ?? y))); })); }); g.addEventListener('pointerleave', () => { rd.hidden = true; cr.setAttribute('opacity', 0); }); return [g, rd];
  }, H, o);
}
export const spark = (v, c, H = 36) => line([{ p: v, c, fill: true, w: 1.5 }], H, { bare: true });
export function bars2(items, H = 170, o = {}) { // [{k, v, n}] up and down bars
  return plot((w, hh) => { if (!items.length) return h('div.empty', 'No trades to show'); const a = Math.min(0, ...items.map(x => x.v)), z = Math.max(0, ...items.map(x => x.v)), L = 54, B = 20, Y = v => 6 + (z - v) / (z - a || 1) * (hh - B - 12), bw = (w - L) / items.length, g = s('svg', { width: w, height: hh }); for (const v of nice(a, z, 3)) g.append(s('line', { x1: L, x2: w, y1: Y(v), y2: Y(v), class: 'gr' }), s('text', { x: L - 6, y: Y(v) + 4, 'text-anchor': 'end' }, (o.f || (x => num(x, 0)))(v))); const ev = Math.ceil(items.length * 34 / (w - L)); items.forEach((x, i) => { const y = Y(Math.max(0, x.v)); g.append(s('rect', { x: L + i * bw + bw * 0.14, width: Math.max(1, bw * 0.72), y, height: Math.max(1, Math.abs(Y(x.v) - Y(0))), rx: 2, class: x.v >= 0 ? 'fu' : 'fd' }, s('title', {}, `${x.k}: ${(o.f || (q => num(q, 0)))(x.v)}${x.n ? `, ${x.n} trades` : ''}`))); if (i % ev === 0) g.append(s('text', { x: L + i * bw + bw / 2, y: hh - 5, 'text-anchor': 'middle' }, x.k)); }); return g; }, H, o);
}
/** matrix of numbers in -1..1 as colored cells */
export function heat(rows, cols, val, txt, o = {}) { return h('div.tw', h('table.heat', h('thead', h('tr', h('th', o.corner || ''), cols.map(c => h('th', c)))), h('tbody', rows.map((r, i) => h('tr', h('th', r), cols.map((c, j) => { const v = val(i, j), ok = v != null && v === v; return h('td', { style: ok ? `--v:${Math.min(1, Math.abs(v)).toFixed(2)};--c:var(${v >= 0 ? '--up' : '--dn'})` : '', title: `${r} / ${c}` }, ok ? txt(i, j, v) : '–'); })))))); }
/** One tick per condition, filled when it is met */
export const ticks = (c, small) => h('div.seg2' + (small ? '.s' : ''), { role: 'img', 'aria-label': `${c.ok} of ${c.n} conditions met` }, c.items.map(x => h('i' + (x.ok ? c.dir > 0 ? '.u' : '.d' : ''), { title: `${x.ok ? 'Met' : 'Missing'}: ${x.t}` })));
/** Where price sits between the day's reference levels. L: [[name, price]] */
export const rail = (px, lo, hi, L) => plot(w => {
  const P = [...L.filter(x => isFinite(x[1])), ['', px], ['', lo], ['', hi]].map(x => x[1]), a = Math.min(...P), z = Math.max(...P), X = v => 24 + (v - a) / (z - a || 1) * (w - 48), g = s('svg', { width: w, height: 84, class: 'rail' }), y = 44, rows = [[], []];
  g.append(s('line', { x1: 0, x2: w, y1: y, y2: y, class: 'ax' }), s('line', { x1: X(lo), x2: X(hi), y1: y, y2: y, class: 'rg' }, s('title', {}, 'This session’s range')));
  L.filter(x => isFinite(x[1])).sort((p, q) => p[1] - q[1]).forEach(([n, v], i) => { const x = X(v), half = n.length * 3.4 + 4; let k = i % 2; if (rows[k].some(r => Math.abs(r[0] - x) < r[1] + half)) k = 1 - k; if (k && Math.abs(x - X(px)) < half + 9) k = rows[0].some(r => Math.abs(r[0] - x) < r[1] + half) ? 2 : 0; g.append(s('line', { x1: x, x2: x, y1: y - 8, y2: y + 8, class: 'tk' }, s('title', {}, `${n} ${num(v)}`))); if (k === 2 || rows[k].some(r => Math.abs(r[0] - x) < r[1] + half)) return; rows[k].push([x, half]); g.append(s('text', { x: Math.max(half, Math.min(w - half, x)), y: k ? y - 15 : y + 24, 'text-anchor': 'middle', class: 'lv' }, n)); });
  const x = X(px); g.append(s('path', { d: `M${x},${y - 3}l-7,-13h14z`, class: 'nw' })); return g;
}, 84, { label: 'Price against key levels' });
export const voteList = (v, total) => h('div.votes', v.map(([n, d]) => h('div', h('span', n), h('i.d' + (d < 0 ? '.y' : '')), h('i.u' + (d > 0 ? '.y' : '')))), h('div.tot', h('span', 'Net'), h('b.' + (tone(total) || 'mu'), total > 20 ? `Bullish ${sgn(total, 0)}` : total < -20 ? `Bearish ${sgn(total, 0)}` : `Neutral ${sgn(total, 0)}`)));
