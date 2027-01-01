// New York time and CME session helpers. All times are unix seconds (UTC).
const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
const cache = new Map();
/** Seconds to add to UTC to get New York wall time. Cached per hour, so DST changes are exact. */
export function nyOffset(t) {
  const k = Math.floor(t / 3600);
  let v = cache.get(k);
  if (v === undefined) {
    const p = {};
    for (const x of fmt.formatToParts(k * 3600000)) p[x.type] = +x.value;
    v = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000 - k * 3600;
    cache.set(k, v);
  }
  return v;
}
export const nyWall = t => t + nyOffset(t);
export const nyDate = t => new Date(nyWall(t) * 1000); // read with getUTC*
export const nyHour = t => { const d = nyDate(t); return d.getUTCHours() + d.getUTCMinutes() / 60; };
export const pad = n => String(n).padStart(2, '0');
export const nyDay = t => { const d = nyDate(t); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
/** UTC start of the 18:00 NY trading session holding t */
export function sessionStart(t) {
  const w = nyWall(t);
  return t - (((w - 64800) % 86400) + 86400) % 86400;
}
/** Trade date: the session that opens at 18:00 belongs to the next calendar day */
export const tradeDate = t => nyDay(sessionStart(t) + 6 * 3600 + 7200);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const fmtTime = t => { const d = nyDate(t); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
export const fmtDate = t => { const d = nyDate(t); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
export const fmtDT = t => `${fmtDate(t)}, ${fmtTime(t)} ET`;
export const parseNY = s => { const u = Date.parse(s.length > 10 ? s + ':00Z' : s + 'T00:00:00Z') / 1000; const g = u - nyOffset(u); return u - nyOffset(g); };

export const SESSIONS = { asia: 'Asia', london: 'London', ny: 'New York', close: 'After hours' };
export function sessionOf(t) {
  const h = nyHour(t);
  return h >= 18 || h < 3 ? 'asia' : h < 9.5 ? 'london' : h < 16 ? 'ny' : 'close';
}

// CME equity-index holidays. full = no trading that date, early = halts 13:00 ET.
function nth(y, m, wd, n) { const f = new Date(Date.UTC(y, m, 1)).getUTCDay(); return 1 + (wd - f + 7) % 7 + (n - 1) * 7; }
function lastMon(y, m) { const l = new Date(Date.UTC(y, m + 1, 0)); return l.getUTCDate() - (l.getUTCDay() + 6) % 7; }
function easter(y) { const a = y % 19, b = y / 100 | 0, c = y % 100, d = (19 * a + b - (b >> 2) - ((b - ((b + 8) / 25 | 0) + 1) / 3 | 0) + 15) % 30, e = (32 + 2 * (b % 4) + 2 * (c >> 2) - d - c % 4) % 7, m = (a + 11 * d + 22 * e) / 451 | 0, n = d + e - 7 * m + 114; return Date.UTC(y, (n / 31 | 0) - 1, n % 31 + 1); }
const hol = new Map();
export function holidays(y) {
  if (hol.has(y)) return hol.get(y);
  const k = (m, d) => `${y}-${pad(m)}-${pad(d)}`, o = {};
  const fixed = (m, d, n) => { const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); return w === 6 ? null : w === 0 ? [k(m, d + 1), n] : [k(m, d), n]; };
  const gf = new Date(easter(y) - 2 * 864e5);
  const full = [fixed(1, 1, "New Year's Day"), fixed(12, 25, 'Christmas'), [k(gf.getUTCMonth() + 1, gf.getUTCDate()), 'Good Friday']];
  const early = [[k(1, nth(y, 0, 1, 3)), 'Martin Luther King Jr. Day'], [k(2, nth(y, 1, 1, 3)), "Presidents' Day"], [k(5, lastMon(y, 4)), 'Memorial Day'], fixed(6, 19, 'Juneteenth'), fixed(7, 4, 'Independence Day'), [k(9, nth(y, 8, 1, 1)), 'Labor Day'], [k(11, nth(y, 10, 4, 4)), 'Thanksgiving'], [k(11, nth(y, 10, 4, 4) + 1), 'Day after Thanksgiving'], [k(12, 24), 'Christmas Eve']];
  for (const x of full) if (x) o[x[0]] = { name: x[1], full: true };
  for (const x of early) if (x) o[x[0]] = { name: x[1], full: false };
  hol.set(y, o);
  return o;
}
/** {open, label, next, nextLabel} for CME equity-index futures at time t */
export function marketStatus(t) {
  const isOpen = x => {
    const d = nyDate(x), h = d.getUTCHours() + d.getUTCMinutes() / 60, wd = d.getUTCDay();
    if (wd === 6 || wd === 5 && h >= 17 || wd === 0 && h < 18) return false;
    if (h >= 17 && h < 18) return false;
    const H = holidays(d.getUTCFullYear())[nyDay(x)];
    if (H) { if (H.full && h < 18) return false; if (!H.full && h >= 13 && h < 18) return false; }
    const td = tradeDate(x), T = holidays(+td.slice(0, 4))[td];
    return !(T && T.full);
  };
  const open = isOpen(t);
  let n = Math.ceil((t + 1) / 900) * 900;
  for (let i = 0; i < 96 * 6 && isOpen(n) === open; i++) n += 900;
  const H = holidays(+nyDay(t).slice(0, 4))[nyDay(t)];
  return { open, next: n, nextLabel: open ? 'Closes' : 'Opens', session: open ? SESSIONS[sessionOf(t)] : 'Closed', holiday: H ? H.name : null };
}
