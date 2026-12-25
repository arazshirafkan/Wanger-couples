// Texts come from web/lang/*.json, which i18n/build.py generates. Names of months and days come from the browser.
/** [code, its own name, first day of the week (0 = Sunday)] */
export const LANGS = [
  ["en", "English", 0], ["fa", "فارسی", 6], ["ar", "العربية", 6], ["tr", "Türkçe", 1], ["es", "Español", 1], ["fr", "Français", 1], ["de", "Deutsch", 1],
  ["ru", "Русский", 1], ["pt", "Português", 0], ["hi", "हिन्दी", 0], ["zh", "中文", 0], ["ja", "日本語", 0], ["ko", "한국어", 0],
];
const DIGITS = { fa: "۰۱۲۳۴۵۶۷۸۹", ar: "٠١٢٣٤٥٦٧٨٩" };
const known = code => LANGS.find(l => l[0] === String(code || "").slice(0, 2).toLowerCase())?.[0];

export const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
export const set = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } };

let texts = {};
export const prefs = {
  lang: "en", cal: get("cal"), theme: get("theme") || "", chosen: !!known(get("lang")),
  set(k, v) { this[k] = v; set(k, v); },
  get calendar() { return this.cal || (this.lang === "fa" ? "j" : "g"); },
  get rtl() { return this.lang === "fa" || this.lang === "ar"; },
  get week() { return LANGS.find(l => l[0] === this.lang)[2]; },
};
/** Loads a language. choose: the person picked it, so remember it. */
export async function setLang(code, choose) {
  code = known(code) || "en";
  const r = await fetch(new URL(`../lang/${code}.json`, import.meta.url));
  if (!r.ok) throw new Error("offline");
  texts = await r.json();
  prefs.lang = code;
  if (choose) { prefs.chosen = true; set("lang", code); }
}
/** The chosen language, else the first of the device's languages that is supported. */
export const firstLang = (...hints) => [get("lang"), ...hints, ...(navigator.languages || [])].map(known).find(Boolean) || "en";

/** Digits in the current language. */
export const n = x => DIGITS[prefs.lang] ? String(x).replace(/\d/g, d => DIGITS[prefs.lang][d]) : String(x);
/** Text in the current language. Names are bidi-isolated: they may run the other way. */
export function t(key, vars) {
  const s = texts[key] ?? key;
  return vars ? s.replace(/\{(\w+)\}/g, (_, k) => k === "name" ? "\u2068" + vars[k] + "\u2069" : vars[k]) : s;
}
const intl = (o, cal = "g") => new Intl.DateTimeFormat(`${prefs.lang}-u-ca-${cal === "j" ? "persian" : "gregory"}-nu-latn`, { timeZone: "UTC", ...o });
/** Names of the 12 months in calendar "g" or "j" (5 April always falls in the first Solar Hijri month). */
export const months = cal => Array.from({ length: 12 }, (_, i) =>
  intl({ month: "long" }, cal).format(cal === "j" ? Date.UTC(2025, 3 + i, 5) : Date.UTC(2025, i, 15)));
/** Seven short day names, starting with the week's first day. */
export const weekdays = () => Array.from({ length: 7 }, (_, i) => intl({ weekday: "narrow" }).format(Date.UTC(2023, 0, 1 + prefs.week + i)));
/** Day, month and year in the language's own order. */
export const gregorian = (iso, year) => n(intl({ day: "numeric", month: "long", ...(year && { year: "numeric" }) }).format(Date.parse(iso)));
/** The heading of a calendar page. */
export const monthTitle = (cal, y, m) => cal === "j" ? `${months("j")[m - 1]} ${n(y)}` : n(intl({ month: "long", year: "numeric" }).format(Date.UTC(y, m - 1, 15)));
