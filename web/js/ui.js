import { fromCal, monthDays, today, toCal } from "./dates.js";
import { icon } from "./art.js";
import { gregorian, months, n, prefs, t } from "./i18n.js";

export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];

export const tg = () => window.Telegram?.WebApp;
const supports = v => tg()?.isVersionAtLeast?.(v);
export const buzz = (kind = "light") => { if (supports("6.1")) kind === "success" ? tg().HapticFeedback.notificationOccurred(kind) : tg().HapticFeedback.impactOccurred(kind); };

export function toast(text) {
  $$(".toast").forEach(e => e.remove());
  const e = document.createElement("div");
  e.className = "toast"; e.setAttribute("role", "status"); e.textContent = text;
  document.body.append(e); setTimeout(() => e.remove(), 2600);
}
export async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast(t("copied")); } catch { window.prompt("", text); }
}
let prompter = null;
/** Remembers the browser's offer to install the app. */
export const installable = () => addEventListener("beforeinstallprompt", e => { e.preventDefault(); prompter = e; });
export function addToHome() {
  if (tg()?.initData && supports("8.0")) tg().addToHomeScreen();
  else if (prompter) { prompter.prompt(); prompter = null; } else toast(t("cantHome"));
}
const ERRORS = { google_required: "googleFail", expired: "expired", bad_auth: "expired", not_configured: "notReady", too_large: "tooBig", already_paired: "notSaved", no_partner: "needPartner", too_many: "tooMany", too_young: "tooYoung",
  circle_banned: "circleNo", circle_closed: "circleNo", circle_name: "circleNo", circle_full: "circleFull", gone: "goneT", taken: "taken", bad_name: "nickS", no_contact: "noContact" };
export const errorText = e => t(ERRORS[e.message] || (e.message === "offline" ? "offline" : "notSaved"));
/** Runs a save; reports failure and returns false instead of throwing. */
export async function attempt(fn, ok) {
  try { await fn(); } catch (e) { console.error(e); toast(errorText(e)); return false; }
  if (ok) { toast(ok); buzz("success"); }
  return true;
}
export const confirmBox = text => new Promise(r => supports("6.2") ? tg().showConfirm(text, r) : r(window.confirm(text)));

export function applyPrefs() {
  const r = document.documentElement;
  r.lang = prefs.lang; r.dir = prefs.rtl ? "rtl" : "ltr"; document.title = t("app");
  const dark = prefs.theme ? prefs.theme === "dark" : (tg()?.initData && tg().colorScheme ? tg().colorScheme === "dark" : matchMedia("(prefers-color-scheme:dark)").matches);
  r.dataset.theme = dark ? "dark" : "light";
  paintBars(getComputedStyle(r).getPropertyValue("--bg").trim());
}
export function paintBars(color) {
  if (supports("6.9")) { tg().setHeaderColor(color); tg().setBackgroundColor(color); }
}

// ───────── back button: the topmost layer (sheet or step) gets it
const layers = [];
const back = () => layers.at(-1)?.();
const syncBack = () => { if (supports("6.1")) layers.length ? tg().BackButton.show() : tg().BackButton.hide(); };
export function initBack() {
  if (supports("6.1")) tg().BackButton.onClick(back);
  addEventListener("keydown", e => { if (e.key === "Escape") back(); });
}
export function pushBack(fn) {
  layers.push(fn); syncBack();
  return () => { const i = layers.lastIndexOf(fn); if (i >= 0) layers.splice(i, 1); syncBack(); };
}

/** Bottom sheet, or a whole page with full. onSave may return false to keep it open. */
export function sheet(title, html, onSave, saveLabel = t("save"), full = false) {
  const s = document.createElement("div"), before = document.activeElement;
  s.className = full ? "shade full" : "shade";
  s.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}" tabindex="-1"><div class="row sp"><h2>${esc(title)}</h2><button class="round" data-close aria-label="${t("close")}">${icon("x")}</button></div>${html}${onSave ? `<button class="btn" data-save>${esc(saveLabel)}</button>` : ""}</div>`;
  document.body.append(s);
  const pop = pushBack(() => s.close());
  s.close = () => { pop(); s.remove(); before?.focus?.({ preventScroll: true }); $$(".shade").forEach(x => x.refresh?.()); };
  s.addEventListener("click", e => { if (e.target === s || e.target.closest("[data-close]")) s.close(); });
  $(".sheet", s).focus({ preventScroll: true });
  if (onSave) $("[data-save]", s).onclick = async e => {
    const b = e.currentTarget;
    if (b.disabled) return;
    b.disabled = true;
    try { if (await onSave(s) !== false) s.close(); } finally { b.disabled = false; }
  };
  return s;
}

/** A page of its own look above everything. onClose runs once, however it is left. */
export function layer(cls, label, html, onClose) {
  const s = document.createElement("div"), before = document.activeElement;
  s.className = "shade layer " + cls; s.setAttribute("role", "dialog"); s.setAttribute("aria-modal", "true"); s.setAttribute("aria-label", label); s.tabIndex = -1;
  s.innerHTML = html;
  document.body.append(s);
  const pop = pushBack(() => s.close());
  s.close = () => { if (!s.isConnected) return; pop(); s.remove(); onClose?.(); before?.focus?.({ preventScroll: true }); $$(".shade").forEach(x => x.refresh?.()); };
  s.addEventListener("click", e => { if (e.target.closest("[data-close]")) s.close(); });
  s.focus({ preventScroll: true });
  return s;
}

/** Any number of choices: buttons with data-v inside root. */
export const multi = root => root.addEventListener("click", e => { const b = e.target.closest("[data-v]"); if (b) { mark(b, !b.classList.contains("on")); buzz(); } });
export const picked = root => $$(".on[data-v]", root).map(b => b.dataset.v);

/** Single-choice group: buttons with data-v inside root. */
export function choice(root, onPick, { optional = false } = {}) {
  root.addEventListener("click", e => {
    const b = e.target.closest("[data-v]");
    if (!b || !root.contains(b)) return;
    const off = optional && b.classList.contains("on");
    $$("[data-v]", root).forEach(x => mark(x, x === b && !off));
    buzz(); onPick?.(off ? "" : b.dataset.v);
  });
}
const mark = (b, on) => { b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); };
export const chosen = root => $(".on[data-v]", root)?.dataset.v || "";
export const opt = (v, label, on, cls = "chip") => `<button type="button" class="${cls}${on ? " on" : ""}" data-v="${esc(v)}" aria-pressed="${!!on}">${label}</button>`;
export const seg = (id, items, value) => `<div class="seg" id="${id}">${items.map(([v, l]) => opt(v, esc(l), v === value, "")).join("")}</div>`;
export const toggle = (id, label, on, ic, sub) => `<label class="toggle">${ic ? icon(ic) : ""}<span>${esc(label)}${sub ? `<small>${esc(sub)}</small>` : ""}</span><input type="checkbox" role="switch" id="${id}" ${on ? "checked" : ""}></label>`;

/** Wheel date picker (Gregorian or Solar Hijri) in el; returns {value, cal, show()}. Values are always ISO dates. */
export function datePicker(el, { value = "", from = -100, to = 0, onChange } = {}) {
  const H = 44, now = today(), p = { value, cal: prefs.calendar };
  let cur, cols, names;
  const range = i => {
    const y = toCal(p.cal, now)[0];
    return i === 0 ? [y + from, y + to] : i === 1 ? [1, 12] : [1, monthDays(p.cal, cur[0], cur[1])];
  };
  const label = (i, v) => i === 1 ? names[v - 1] : n(v);
  const fill = i => {
    const [a, b] = range(i);
    cur[i] = Math.min(b, Math.max(a, cur[i]));
    cols[i].innerHTML = Array.from({ length: b - a + 1 }, (_, k) => `<div>${label(i, a + k)}</div>`).join("");
    cols[i].scrollTop = (cur[i] - a) * H;
    light(i);
  };
  const light = i => { const k = cur[i] - range(i)[0]; [...cols[i].children].forEach((c, j) => { c.className = j === k ? "on" : Math.abs(j - k) === 1 ? "near" : ""; }); };
  const emit = () => { p.value = fromCal(p.cal, ...cur); onChange?.(p.value); };
  const build = () => {
    names = months(p.cal); cur = toCal(p.cal, p.value || "2000-01-01");
    if (!p.value && to > 0) cur = toCal(p.cal, now);
    el.innerHTML = seg("", [["g", t("greg")], ["j", t("jal")]], p.cal) + `<div class="wheel">${[1, 2, 0].map(i => `<div data-c="${i}" tabindex="0" role="listbox"></div>`).join("")}</div>`;
    cols = []; $$("[data-c]", el).forEach(c => { cols[c.dataset.c] = c; });
    [0, 1, 2].forEach(fill);
    cols.forEach((c, i) => {
      c.onscroll = () => {
        const [a, b] = range(i), v = Math.min(b, Math.max(a, a + Math.round(c.scrollTop / H)));
        if (v === cur[i]) return;
        cur[i] = v; light(i);
        if (i < 2 && range(2)[1] !== cols[2].children.length) fill(2);
        emit();
      };
      c.onclick = e => { const k = [...c.children].indexOf(e.target); if (k >= 0) c.scrollTo({ top: k * H, behavior: "smooth" }); };
      c.onkeydown = e => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); c.scrollTo({ top: (cur[i] - range(i)[0] + d) * H }); } };
    });
    choice($(".seg", el), v => { p.cal = v; prefs.set("cal", v); build(); });
  };
  p.show = build;
  build();
  if (value || to > 0) p.value = fromCal(p.cal, ...cur);
  return p;
}
export function fmtDate(s, cal = prefs.calendar, year = true) {
  if (cal !== "j") return gregorian(s, year);
  const [y, m, d] = toCal(cal, s);
  return `${n(d)} ${months("j")[m - 1]}${year ? " " + n(y) : ""}`;
}

/** Reads a photo and re-encodes it as JPEG: at most `max` px, and small enough to store. */
export async function readPhoto(file, max, { square = false, bytes = 450000 } = {}) {
  const url = URL.createObjectURL(file);
  try {
    const im = new Image(); im.src = url; await im.decode();
    let w = im.naturalWidth, h = im.naturalHeight;
    const side = Math.min(w, h), k = Math.min(1, max / (square ? side : Math.max(w, h)));
    const c = document.createElement("canvas"), x = c.getContext("2d");
    for (let f = 1; ; f *= .75) {
      c.width = Math.round((square ? side : w) * k * f); c.height = Math.round((square ? side : h) * k * f);
      const dw = w * k * f, dh = h * k * f;
      x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
      x.drawImage(im, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh);
      const out = c.toDataURL("image/jpeg", .8);
      if (out.length <= bytes || f < .2) return out;
    }
  } finally { URL.revokeObjectURL(url); }
}
/** One image, or with many an array of images. Null when the person backs out. */
export function pickFile(capture, many) {
  return new Promise(r => {
    const i = document.createElement("input");
    i.type = "file"; i.accept = "image/*"; i.multiple = !!many; if (capture) i.capture = "environment";
    i.onchange = () => r(many ? [...i.files] : i.files[0]); i.oncancel = () => r(null); i.click();
  });
}
