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

/** Cycle estimate. Ovulation is counted back from the next period. */
export function cyclePhase(c, now = today()) {
  const len = Math.min(45, Math.max(21, Math.trunc(+c.len) || 28)), per = Math.min(10, Math.max(2, Math.trunc(+c.per) || 5));
  const day = ((daysBetween(c.start, now) % len) + len) % len + 1, ov = len - 14;
  const key = day <= per ? "period" : day < ov ? "follicular" : day <= ov + 2 ? "ovulation" : day <= len - 5 ? "luteal" : "pms";
  return { day, len, per, key };
}
export const addDays = (s, k) => fromNum(num(s) + k);
/** 0 = Sunday */
export const weekday = s => ((num(s) + 4) % 7 + 7) % 7;
