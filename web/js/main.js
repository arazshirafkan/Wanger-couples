import { art } from "./art.js";
import { finishSignIn, signedIn } from "./auth.js";
import { daysBetween, today } from "./dates.js";
import { firstLang, get, prefs, set, setLang, t } from "./i18n.js";
import { join, load, one, put, saveZone, start, startDemo, store } from "./store.js";
import { browserPage, languagePage, loginView } from "./login.js";
import { onboard } from "./onboarding.js";
import { missOverlay, openPage, render, wire } from "./screens.js";
import { chatOpen } from "./chat.js";
import { gate, watchLock } from "./lock.js";
import { clocks } from "./duo.js";
import { keepPush } from "./push.js";
import { $, applyPrefs, errorText, initBack, installable, tg, toast } from "./ui.js";

const SYNC_MS = 8000, DEAD = ["expired", "bad_auth"];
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
const badge = () => { navigator.setAppBadge?.(store.unread || 0).catch?.(() => {}); };
async function sync() {
  clearTimeout(timer);
  if (!live) return;
  if (!document.hidden) {
    try { await load(); if (chatOpen()) store.unread = 0; badge(); missOverlay(); await bumpStreak(); }
    catch (e) {
      if (e.message === "google_required") return location.reload();  // logged out on another device
      if (DEAD.includes(e.message)) { live = false; return message(errorText(e)); }
    }
  }
  timer = setTimeout(sync, SYNC_MS);
}

/** An invite link that was opened in a browser. */
async function useInvite() {
  const code = get("join");
  if (!code || store.demo) return;
  const r = await join(code);
  set("join", null);
  if (r === "joined") { await load(); toast(t("joined")); } else if (r === "invalid" || r === "full") toast(t("joinBad"));
}

async function boot(tgUser) {
  try { await load(); if (!tgUser) await useInvite(); } catch (e) {
    if (e.message === "google_required") { if (tgUser && !prefs.chosen) await languagePage(); await loginView(tgUser); return boot(tgUser); }
    return message(errorText(e), DEAD.includes(e.message) ? null : () => boot(tgUser));
  }
  if (!prefs.chosen && store.serverLang) { await setLang(store.serverLang).catch(() => {}); applyPrefs(); }
  if (!one("meta", "u" + store.me)?.done) await onboard(tgUser?.first_name || store.name);
  live = true;
  render(); scrollTo(0, 0); missOverlay();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (zone && zone !== store.tz && !store.demo) saveZone(zone).catch(() => {});  // reminders arrive at the local hour
  bumpStreak(); badge(); keepPush(openPage);
  const go = sessionStorage.getItem("go");
  if (go) { sessionStorage.removeItem("go"); openPage(go); }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) sync(); });
  timer = setTimeout(sync, SYNC_MS);
}

(async () => {
  // Read before anything else: Telegram passes the signed launch data in the URL fragment.
  const init0 = new URLSearchParams(location.hash.slice(1)).get("tgWebAppData"), q = new URLSearchParams(location.search);
  applyPrefs();
  if (init0) await telegramReady();
  const init = tg()?.initData || init0;
  let tgUser = null;
  try { tgUser = init && JSON.parse(new URLSearchParams(init).get("user")); } catch { /* the server decides whether it is valid */ }
  try { await setLang(firstLang(q.get("lang"), tgUser?.language_code)); }
  catch { return message("Could not load. Check your connection.", () => location.reload()); }
  if (tg()?.initData) { tg().ready(); tg().expand(); tg().onEvent("themeChanged", applyPrefs); }
  matchMedia("(prefers-color-scheme:dark)").addEventListener("change", applyPrefs);
  applyPrefs(); initBack(); installable();
  const changed = () => { if (live) { render(); missOverlay(); } };

  watchLock(); setInterval(clocks, 15000);
  if (init) { start(init, changed); wire(); await gate(); return boot(tgUser || {}); }
  if (q.has("demo")) { await startDemo(changed); wire(); if (!q.has("lang")) await languagePage(); await loginView(); return boot(); }

  // In a browser: the installable web app, or the page that Telegram opened for Google sign-in.
  if (q.has("join")) set("join", q.get("join").slice(0, 64));
  if (q.has("tg")) sessionStorage.setItem("tg", "1");
  if (q.has("go")) sessionStorage.setItem("go", q.get("go"));
  const back = await finishSignIn(q);
  if (location.search) history.replaceState(null, "", location.pathname);
  navigator.serviceWorker?.register("sw.js").catch(() => {});  // opens without a connection and can be installed
  start("", changed); wire();
  if (signedIn()) await gate();
  if (back === false) toast(t("googleFail"));
  if (sessionStorage.getItem("tg")) return browserPage();
  if (!signedIn()) { if (!prefs.chosen) await languagePage(); await loginView(); }
  boot();
})();
