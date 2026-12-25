import { art, icon } from "./art.js";
import { signedIn, signIn, signOut } from "./auth.js";
import { LANGS, prefs, setLang, t } from "./i18n.js";
import { linkCode, load, store } from "./store.js";
import { $, applyPrefs, attempt, choice, copy, errorText, esc, opt, sheet, tg, toast } from "./ui.js";

const GOOGLE = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="#4285F4" d="M23 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.2a5.3 5.3 0 0 1-2.3 3.5v2.9h3.7c2.2-2 3.4-5 3.4-8.6z"/><path fill="#34A853" d="M12 23.5c3.1 0 5.7-1 7.6-2.8l-3.7-2.9c-1 .7-2.3 1.1-3.9 1.1-3 0-5.5-2-6.4-4.7H1.8v3A11.5 11.5 0 0 0 12 23.5z"/><path fill="#FBBC05" d="M5.6 14.2a7 7 0 0 1 0-4.4v-3H1.8a11.5 11.5 0 0 0 0 10.4z"/><path fill="#EA4335" d="M12 5.1c1.7 0 3.2.6 4.4 1.7l3.3-3.3A11.5 11.5 0 0 0 1.8 6.8l3.8 3C6.5 7.1 9 5.1 12 5.1z"/></svg>`;

/** The 13 languages, each under its own name. */
export function langSheet(done) {
  const s = sheet(t("lang"), `<div class="list" id="ll">${LANGS.map(([c, name]) => opt(c, `<span lang="${c}">${name}</span>`, c === prefs.lang, "tile")).join("")}</div>`);
  choice($("#ll", s), async v => { if (await attempt(() => setLang(v, true))) { applyPrefs(); s.close(); done(); } });
}
const langButton = () => `<button class="pill lang" id="lg" aria-label="${t("lang")}">${icon("globe")} ${LANGS.find(l => l[0] === prefs.lang)[1]}</button>`;
const legal = () => `<p class="mute small legallinks">${["privacy", "terms"].map(k => `<a href="${k}.html#${prefs.lang}" target="_blank" rel="noopener">${t(k)}</a>`).join(" · ")}</p>`;
const google = label => `<button class="btn google" id="go">${GOOGLE} ${label}</button>`;

/** The very first page: the language. The device's own is marked already. Resolves once it is chosen. */
export function languagePage() {
  return new Promise(resolve => {
    const draw = () => {
      $("#app").innerHTML = `<div class="ob langs"><header>${art.logo()}<h1>${t("pickLang")}</h1><p class="mute">${t("pickLangS")}</p></header><div class="list two3" id="ll">${LANGS.map(([c, name]) => opt(c, `<span lang="${c}" dir="auto">${name}</span>${icon("check")}`, c === prefs.lang, "tile")).join("")}</div><footer><button class="btn" id="nx">${t("cont")}</button></footer></div>`;
      choice($("#ll"), async v => {
        const y = scrollY;
        if (!await attempt(() => setLang(v))) return draw();
        applyPrefs(); draw(); scrollTo(0, y); $(`[data-v="${v}"]`).focus({ preventScroll: true });
      });
      $("#nx").onclick = async () => { if (await attempt(() => setLang(prefs.lang, true))) resolve(); };
    };
    draw();
  });
}

/** Resolves when this person has an account. Google refuses to sign people in inside Telegram, so there it opens the browser. */
export function loginView(tgUser) {
  return new Promise(resolve => {
    let timer, waiting = false;
    const url = () => `${location.origin}${location.pathname}?tg=1&lang=${prefs.lang}`;
    const poll = async () => {
      clearTimeout(timer);
      if (!document.hidden) try { await load(); document.removeEventListener("visibilitychange", poll); return resolve(); } catch { /* not linked yet */ }
      timer = setTimeout(poll, 3000);
    };
    const go = async () => {
      if (store.demo) return resolve();
      if (!tgUser) return signIn();
      if (tg()?.openLink) tg().openLink(url(), { try_browser: tg().platform === "ios" ? "safari" : "chrome" }); else window.open(url(), "_blank", "noopener");
      if (!waiting) { waiting = true; draw(); document.addEventListener("visibilitychange", poll); poll(); }
    };
    const draw = () => {
      $("#app").innerHTML = `<div class="ob hero">${langButton()}${art.hero()}<h1>${t("heroTitle")}</h1><p class="mute">${t("heroSub")}</p>${google(t("google"))}${waiting
        ? `<div class="wait"><div class="spin"></div><p>${t("googleWait")}</p></div><p class="mute small">${t("googleHint")}</p><button class="btn text" id="cp">${t("copyLink")}</button>`
        : `<p class="mute small">${t("googleWhy")}</p>${legal()}`}</div>`;
      $("#lg").onclick = () => langSheet(draw);
      $("#go").onclick = go;
      if (waiting) $("#cp").onclick = () => copy(url());
    };
    draw();
  });
}

/** The page that Telegram opened in the browser: sign in, then hand a one-time code to the bot. */
export async function browserPage() {
  const page = (body, wire) => {
    const draw = () => { $("#app").innerHTML = `<div class="ob hero">${langButton()}${art.hero()}${body()}</div>`; $("#lg").onclick = () => langSheet(draw); wire(); };
    draw();
  };
  if (!signedIn()) return page(() => `<h1>${t("heroTitle")}</h1><p class="mute">${t("googleWhy")}</p>${google(t("google"))}${legal()}`, () => { $("#go").onclick = signIn; });
  let r;
  try { await load(); r = await linkCode(); } catch (e) {
    if (e.message === "google_required") { await signOut(); return browserPage(); }
    toast(errorText(e));
    return page(() => `<h1>${t("heroTitle")}</h1><button class="btn" id="rt">${t("retry")}</button>`, () => { $("#rt").onclick = browserPage; });
  }
  page(() => `<h1>${t("app")} 💞</h1><p>${t("linkTg")}</p><p class="mute" dir="ltr">${esc(store.email)}</p><a class="btn" href="https://t.me/${esc(r.bot)}?start=g_${esc(r.code)}">${icon("send", "flip")} ${t("openTg")}</a><button class="btn text" id="out">${t("logout")}</button>`,
    () => { $("#out").onclick = async () => { await signOut(); browserPage(); }; });
}
