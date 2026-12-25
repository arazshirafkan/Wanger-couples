// Pure date logic on "YYYY-MM-DD" strings. bot/logic.py mirrors it, so change both together.
const DAY = 864e5;
const div = (a, b) => Math.trunc(a / b), mod = (a, b) => a - div(a, b) * b;
const pad = n => String(n).padStart(2, "0");

export const iso = (y, m, d) => `${String(y).padStart(4, "0")}-${pad(m)}-${pad(d)}`;
export const parts = s => s.split("-").map(Number);
export const num = s => { const [y, m, d] = parts(s); return Date.UTC(y, m - 1, d) / DAY; };
export const fromNum = n => new Date(n * DAY).toISOString().slice(0, 10);
/** Today in the user's own time zone. */
export const today = (now = new Date()) => iso(now.getFullYear(), now.getMonth() + 1, now.getDate());
export const daysBetween = (a, b) => num(b) - num(a);

const BREAKS = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];
function jalaliYear(jy) {
  const gy = jy + 621;
  let leapJ = -14, jp = BREAKS[0], jump = 0;
  for (const jm of BREAKS.slice(1)) {
    jump = jm - jp;
    if (jy < jm) break;
    leapJ += div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }
  let n = jy - jp;
  leapJ += div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ++;
  const march = 20 + leapJ - (div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150);
  if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
  return { leap: mod(mod(n + 1, 33) - 1, 4) === 0, start: num(iso(gy, 3, march)) };
}
export function toJalali(s) {
  const n = num(s);
  let y = parts(s)[0] - 621, start = jalaliYear(y).start;
  if (n < start) start = jalaliYear(--y).start;
  const k = n - start;
  return k < 186 ? [y, div(k, 31) + 1, k % 31 + 1] : [y, div(k - 186, 30) + 7, (k - 186) % 30 + 1];
}
export function fromJalali(y, m, d) {
  return fromNum(jalaliYear(y).start + (m - 1) * 31 - Math.max(0, m - 7) + Math.min(d, monthDays("j", y, m)) - 1);
}
export function monthDays(cal, y, m) {
  if (cal === "j") return m < 7 ? 31 : m < 12 || jalaliYear(y).leap ? 30 : 29;
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
export const toCal = (cal, s) => cal === "j" ? toJalali(s) : parts(s);
export const fromCal = (cal, y, m, d) =>
  cal === "j" ? fromJalali(y, m, d) : iso(y, m, Math.min(d, monthDays("g", y, m)));

/** Next date of an event, or null when a one-off event is over. */
export function nextOccurrence(e, now = today()) {
  if (e.date >= now) return e.date;
  if (e.repeat === "none") return null;
  const cal = e.cal === "j" ? "j" : "g", [, m, d] = toCal(cal, e.date), y = toCal(cal, now)[0];
  const o = fromCal(cal, y, m, d);
  return o >= now ? o : fromCal(cal, y + 1, m, d);
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
/** Cycle estimate from the last period. Ovulation is counted back from the next one.
 *  late: days since the expected start; null while the period is not due (or was probably just not logged). */
export function cyclePhase(c, now = today()) {
  const tested = c.lh ? daysBetween(c.start, c.lh) : 0;  // ovulation is a day after the positive test
  const len = clamp(tested >= 5 && tested <= 40 ? tested + 16 : Math.trunc(+c.len) || 28, 21, 45), gap = daysBetween(c.start, now), day = ((gap % len) + len) % len + 1, ov = len - 14;
  const per = c.end && gap >= 0 && gap < len ? clamp(daysBetween(c.start, c.end) + 1, 1, 10) : clamp(Math.trunc(+c.per) || 5, 2, 10);
  const key = day <= per ? "period" : day < ov ? "follicular" : day <= ov + 2 ? "ovulation" : day <= len - 5 ? "luteal" : "pms";
  return { day, len, per, key, late: gap >= len && gap <= len + 14 ? gap - len : null };
}
/** The six fertile days that belong to the cycle of a day: [first, last]. */
export function fertile(c, now = today()) {
  const x = cyclePhase(c, now), first = addDays(now, 1 - (x.late === null ? x.day : 1));
  return [addDays(first, x.len - 14 - 6), addDays(first, x.len - 14 - 1)];
}
/** The week of a pregnancy that is running (1 to 43), counted back from the due date: 40 weeks. */
export const pregnancyWeek = (due, now = today()) => clamp(Math.floor((280 - daysBetween(now, due)) / 7) + 1, 1, 43);
/** The phase of any day, from the logged periods where there are some: {key, logged} or null when unknown. */
export function phaseOn(c, day, now = today()) {
  const i = c.periods.findLastIndex(p => p.s <= day), p = c.periods[i], next = c.periods[i + 1];
  if (!p) return null;
  if (!next) {
    if (c.mode === "preg") return null;
    const { late, len } = cyclePhase(c, now);
    if (late && day >= addDays(c.start, len)) return day < now ? null : { ...cyclePhase({ ...c, start: now, end: null }, day), logged: false };
    const x = cyclePhase(c, day);
    return { ...x, logged: x.key === "period" && day <= now && daysBetween(c.start, day) < x.len };
  }
  const len = daysBetween(p.s, next.s), x = cyclePhase({ start: p.s, end: p.e, per: c.per, len }, day);
  return x.key === "period" && daysBetween(p.s, day) < x.per ? { ...x, logged: true } : len < 21 || len > 45 ? null : { ...x, logged: false };
}
/** Averages of the last six cycles. base: what the person typed, used until there is something to average. */
export function cycleStats(periods, base) {
  const avg = (a, or) => a.length ? Math.round(a.reduce((x, y) => x + y) / a.length) : or;
  const lens = periods.slice(1).map((p, i) => daysBetween(periods[i].s, p.s)).filter(d => d >= 15 && d <= 60).slice(-6);
  const pers = periods.filter(p => p.e).map(p => daysBetween(p.s, p.e) + 1).slice(-6);
  return { len: avg(lens, base.len), per: avg(pers, base.per), lens, pers, spread: lens.length > 1 ? Math.max(...lens) - Math.min(...lens) : null };
}
/** The stored row for a list of periods {s: first day, e: last day or null}, oldest first. more: mode, due and lh, where they are set. */
export function cycleRow(periods, base, share, more = {}) {
  periods = [...periods].sort((a, b) => a.s < b.s ? -1 : 1).slice(-36);
  const last = periods.at(-1), { len, per } = cycleStats(periods, base);
  return { start: last.s, end: last.e || null, len, per, base, share, periods, ...more };
}
/** Logs a first day. A period that began less than two weeks from it is the same one, so it is moved. */
export function startPeriod(periods, day) {
  const same = periods.find(p => Math.abs(daysBetween(p.s, day)) < 14), e = same?.e;
  return [...periods.filter(p => p !== same), { s: day, e: e && e >= day && daysBetween(day, e) < 14 ? e : null }];
}
/** The period that includes the day, or that could have ended on it. */
export const periodAt = (periods, day) => periods.findLast(p => p.s <= day && daysBetween(p.s, day) < 14);
export const addDays = (s, k) => fromNum(num(s) + k);
/** 0 = Sunday */
export const weekday = s => ((num(s) + 4) % 7 + 7) % 7;
/** At least 16 years old: the app's minimum age. An empty date passes. */
export const oldEnough = bday => { const [y, m, d] = today().split("-"); return !bday || bday <= `${y - 16}-${m}-${d}`; };
