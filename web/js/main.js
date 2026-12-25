import { art } from "./art.js";
import { daysBetween, today } from "./dates.js";
import { prefs, t } from "./i18n.js";
import { load, one, put, start, startDemo, store } from "./store.js";
import { onboard } from "./onboarding.js";
import { render, wire } from "./screens.js";
import { $, applyPrefs, errorText, initBack, tg } from "./ui.js";

const SYNC_MS = 8000;
let live = false, timer;

const message = (text, retry) => {
  $("#app").innerHTML = `<div class="center">${art.empty()}<p>${text}</p>${retry ? `<button class="btn" id="rt">${t("retry")}</button>` : ""}</div>`;
  if (retry) $("#rt").onclick = () => { $("#app").innerHTML = `<div class="center"><div class="spin"></div></div>`; retry(); };
};
const telegramReady = () => new Promise(r => {
  const s = $("#tgjs");
  if (tg()) return r();
  s.addEventListener("load", r); s.addEventListener("error", r); setTimeout(r, 4000);
});

/** One step a day whenever either of the two opens the app. */
async function bumpStreak() {
  const s = one("streak", "couple"), day = today(), gap = s ? daysBetween(s.last, day) : null;
  if (gap !== null && gap <= 0) return;
  await put("streak", "couple", { count: gap === 1 ? s.count + 1 : 1, last: day }).catch(() => {});
}
async function sync() {
  clearTimeout(timer);
  if (!document.hidden) {
    try { await load(); await bumpStreak(); }
    catch (e) { if (e.message === "expired" || e.message === "bad_auth") { live = false; return message(errorText(e)); } }
  }
  timer = setTimeout(sync, SYNC_MS);
}

async function boot(user) {
  try { await load(); } catch (e) {
    const fatal = ["expired", "bad_auth"].includes(e.message);
    return message(errorText(e), fatal ? null : () => boot(user));
  }
  if (!prefs.chosen && store.serverLang) { prefs.set("lang", store.serverLang); applyPrefs(); }
  if (!one("meta", "u" + store.me)?.done) await onboard(user?.first_name);
  live = true;
  render(); scrollTo(0, 0);
  bumpStreak();
  document.addEventListener("visibilitychange", () => { if (!document.hidden && live) sync(); });
  timer = setTimeout(sync, SYNC_MS);
}

(async () => {
  applyPrefs();
  // Read before anything else: Telegram passes the signed launch data in the URL fragment.
  const fromHash = new URLSearchParams(location.hash.slice(1)).get("tgWebAppData");
  await telegramReady();
  const init = tg()?.initData || fromHash;
  if (tg()?.initData) { tg().ready(); tg().expand(); tg().onEvent("themeChanged", applyPrefs); }
  matchMedia("(prefers-color-scheme:dark)").addEventListener("change", applyPrefs);
  applyPrefs(); initBack();
  const changed = () => { if (live) render(); };
  if (init) start(init, changed);
  else if (new URLSearchParams(location.search).has("demo")) startDemo(changed);
  else return message(t("openBot"));
  wire();
  let user = null;
  try { user = JSON.parse(new URLSearchParams(init).get("user")); } catch { /* the server decides whether it is valid */ }
  boot(user);
})();
