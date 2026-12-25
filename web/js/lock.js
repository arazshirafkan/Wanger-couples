// The app lock: a 4-digit code, and the device's own fingerprint or face check where there is one. It hides the app on this device; it is not encryption.
import { art, icon } from "./art.js";
import { get, n, set, t } from "./i18n.js";
import { logOut } from "./store.js";
import { $, attempt, buzz, confirmBox, sheet, tg, toast } from "./ui.js";

const AWAY = 60000, read = () => { try { return JSON.parse(get("lock")); } catch { return null; } };
export const locked = () => !!read();
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))), un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function hash(code, salt) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveBits"]);
  return b64(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: un64(salt), iterations: 200000 }, key, 256));
}

/** A keypad in root; full(code) runs after the fourth digit and may return a text to show. */
function pad(root, title, full, extra = "") {
  let code = "", busy = false;
  root.innerHTML = `${art.logo()}<h2 id="kt" role="status">${title}</h2><div class="pins">${"<i></i>".repeat(4)}</div><div class="keys" dir="ltr">${[1, 2, 3, 4, 5, 6, 7, 8, 9, "", 0, "x"].map(k => k === "" ? "<i></i>" : `<button data-n="${k}" ${k === "x" ? `aria-label="${t("delete")}"` : ""}>${k === "x" ? icon("back2") : n(k)}</button>`).join("")}</div>${extra}`;
  const show = () => root.querySelectorAll(".pins i").forEach((e, i) => { e.className = i < code.length ? "on" : ""; });
  const type = async k => {
    if (busy) return;
    code = k === "x" ? code.slice(0, -1) : (code + k).slice(0, 4); buzz(); show();
    if (code.length < 4) return;
    busy = true;
    const text = await full(code);
    busy = false; code = "";
    if (text && root.isConnected) { $("#kt", root).textContent = text; show(); }
  };
  root.onclick = e => { const b = e.target.closest("[data-n]"); if (b) type(b.dataset.n); };
  root.tabIndex = -1; root.focus({ preventScroll: true });
  root.onkeydown = e => { if (/^\d$/.test(e.key)) type(e.key); else if (e.key === "Backspace") type("x"); };
}

let open = null;
/** Covers the app until the code is entered. Resolves at once when there is no lock. */
export function gate() {
  const l = read();
  if (!l) return Promise.resolve();
  return open ||= new Promise(done => {
    const o = document.createElement("div"), others = () => [...document.body.children].filter(x => x !== o && x.tagName !== "SCRIPT");
    o.className = "lock"; o.setAttribute("role", "dialog"); o.setAttribute("aria-modal", "true"); o.setAttribute("aria-label", t("lockT"));
    document.body.append(o); others().forEach(x => { x.inert = true; });
    const free = () => { others().forEach(x => { x.inert = false; }); o.remove(); set("lockBad", null); open = null; done(); };
    const wait = () => { const [k, at] = (get("lockBad") || "0,0").split(",").map(Number); return k >= 5 ? Math.max(0, Math.ceil((at + 30000 - Date.now()) / 1000)) : 0; };
    pad(o, t("lockEnter"), async code => {
      if (wait()) return t("lockWait", { n: n(wait()) });
      if (await hash(code, l.salt) === l.hash) return free();
      set("lockBad", `${+(get("lockBad") || "0").split(",")[0] + 1},${Date.now()}`); buzz("medium");
      return wait() ? t("lockWait", { n: n(wait()) }) : t("lockWrong");
    }, `${l.cred ? `<button class="btn line" id="bio">${icon("shield")} ${t("lockBio")}</button>` : ""}<button class="link" id="fg">${t("lockForgot")}</button>`);
    const bio = async () => {
      try { await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: [{ type: "public-key", id: un64(l.cred) }], userVerification: "required", timeout: 60000 } }); free(); }
      catch (e) { console.warn("lock", e.name); }  // cancelled: the code still works
    };
    if (l.cred) { $("#bio", o).onclick = bio; if (document.hasFocus()) bio(); }
    $("#fg", o).onclick = async () => { if (await confirmBox(t("logoutQ")) && await attempt(logOut)) { set("lock", null); location.reload(); } };
  });
}
/** Locks again after a minute in the background. */
export function watchLock() {
  let left = 0;
  document.addEventListener("visibilitychange", () => { if (document.hidden) left = Date.now(); else if (left && Date.now() - left > AWAY) gate(); });
}

const canBio = async () => !tg()?.initData && !!await window.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable?.().catch(() => false);
export async function lockSheet(done) {
  if (locked()) {
    const s = sheet(t("lockT"), `<p class="mute">${t("lockS")}</p>${await canBio() && !read().cred ? `<button class="btn" id="lb">${icon("shield")} ${t("lockBio")}</button>` : ""}<button class="btn line danger" id="lo">${icon("unlink")} ${t("lockOff")}</button>`);
    $("#lo", s).onclick = async () => { await gate(); set("lock", null); toast(t("saved")); s.close(); done(); };
    if ($("#lb", s)) $("#lb", s).onclick = async () => {
      try {
        const c = await navigator.credentials.create({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), rp: { name: t("app") }, user: { id: crypto.getRandomValues(new Uint8Array(16)), name: t("app"), displayName: t("app") }, pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }], authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required" }, timeout: 60000 } });
        set("lock", JSON.stringify({ ...read(), cred: b64(c.rawId) })); toast(t("saved")); s.close();
      } catch (e) { console.warn("lock", e.name); toast(t("notSaved")); }
    };
    return;
  }
  const s = sheet(t("lockT"), `<p class="mute">${t("lockS")}</p><div class="lockin"></div>`), root = $(".lockin", s);
  let first = "";
  pad(root, t("lockNew"), async code => {
    if (!first) { first = code; return t("lockAgain"); }
    if (code !== first) { first = ""; return `${t("lockDiff")} ${t("lockNew")}`; }
    const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
    set("lock", JSON.stringify({ salt, hash: await hash(code, salt) }));
    if (!locked()) toast(t("notSaved")); else toast(t("saved"));
    s.close(); done();
  });
}
