// Data layer: verified calls to Supabase, a local cache of the couple's rows, incremental sync.
import { SUPABASE_KEY, SUPABASE_URL } from "../config.js";
import { signOut, token } from "./auth.js";
import { prefs } from "./i18n.js";

export const store = { me: "", couple: "", partner: null, bot: "", email: "", name: "", telegram: false, notify: {}, unread: 0, seen: 0, push: "", serverLang: null, tz: null, circle: false, question: null, demo: false };
let init = "", since = 0, docs = new Map(), busy = new Map(), epoch = 0, changed = () => {};
const key = (c, id) => c + "/" + id;

export class ApiError extends Error {}

/** The caller is known by Telegram's signed launch data (init) or, outside Telegram, by the Google session. */
async function call(name, args, again) {
  let r;
  try {
    const access = init ? null : await token(again);
    r = await fetch(`${SUPABASE_URL.replace(/\/$/, "")}/rest/v1/rpc/${name}`, {
      method: "POST", body: JSON.stringify({ p_init: init, ...args }), signal: AbortSignal.timeout(30000),
      headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY, ...(access && { Authorization: "Bearer " + access }) },
    });
  } catch (e) { throw new ApiError(e.message === "google_required" ? e.message : "offline"); }
  const body = await r.json().catch(() => null);
  if (r.ok) return body;
  if (r.status === 401 && !init && !again && body?.message !== "google_required") return call(name, args, true);  // the session ran out early
  throw new ApiError(body?.message || "offline");
}
let rpc = call;

export function start(initData, onChange) { init = initData; changed = onChange; }

/** In-browser preview without an account or a server: open the page with ?demo */
export async function startDemo(onChange) { store.demo = true; changed = onChange; rpc = (await import("./demo.js")).fakeServer(); }

function apply(rows) {
  let dirty = false;
  for (const r of rows) {
    const k = key(r.coll, r.id), old = docs.get(k);
    if (busy.has(k) || (old && old.u >= r.u && !(r.del && r.coll === "cycle"))) continue;
    if (r.del) { if (docs.delete(k)) dirty = true; continue; }
    docs.set(k, { id: r.id, coll: r.coll, u: r.u, author: r.author == null ? null : String(r.author), ...r.data });
    dirty = true;
  }
  return dirty;
}

export async function load() {
  const at = epoch, r = await rpc("app_load", { p_since: since, p_lang: prefs.chosen ? prefs.lang : null });
  if (at !== epoch) return;  // the account was reset while this was on its way
  if (store.couple && r.couple !== store.couple) {  // joined a partner: start from a clean copy
    docs = new Map(); since = 0; store.couple = ""; epoch++;
    return load();
  }
  const state = () => JSON.stringify([store.partner, store.couple, store.unread, store.push, store.question, store.circle, store.spicy]), before = state();
  Object.assign(store, { me: r.me, couple: r.couple, partner: r.partner, bot: r.bot, serverLang: r.lang, email: r.email, name: r.name, telegram: r.telegram, notify: r.notify || {}, unread: r.unread || 0, seen: r.seen, push: r.push, tz: r.tz, circle: !!r.circle, spicy: !!r.spicy, question: r.question });
  since = r.now;
  if (apply(r.docs) || before !== state()) changed();
}

export const all = coll => [...docs.values()].filter(d => d.coll === coll);
export const one = (coll, id) => docs.get(key(coll, id));
export const mine = coll => one(coll, store.me);
export const theirs = coll => store.partner && one(coll, store.partner.id);

const guard = (k, d) => { const c = (busy.get(k) || 0) + d; if (c) busy.set(k, c); else busy.delete(k); };

/** Shows the change at once, saves it, and takes it back if saving fails. Throws ApiError. */
export async function put(coll, id, data) {
  id = String(id);
  const k = key(coll, id), old = docs.get(k), row = { id, coll, u: old?.u || 0, author: old?.author || store.me, ...data };
  if (coll === "snap") delete row.img;
  docs.set(k, row); guard(k, 1); changed();
  try {
    row.u = await rpc("app_put", { p_coll: coll, p_id: id, p_data: data });
  } catch (e) {
    if (docs.get(k) === row) { if (old) docs.set(k, old); else docs.delete(k); }
    changed(); throw e;
  } finally { guard(k, -1); }
}
export async function remove(coll, id) {
  const k = key(coll, id), old = docs.get(k);
  docs.delete(k); guard(k, 1); changed();
  try { await rpc("app_delete", { p_coll: coll, p_id: String(id) }); }
  catch (e) { if (old) docs.set(k, old); changed(); throw e; }
  finally { guard(k, -1); }
}
/** coll: "snap" | "photo" | "chat" */
export const image = (coll, id) => rpc("app_image", { p_coll: coll, p_id: id });
/** A full-size diary photo. It stays on the server; the entry keeps its id and a thumbnail. */
export const uploadPhoto = (id, data) => rpc("app_put", { p_coll: "photo", p_id: id, p_data: data });
export const inviteCode = () => rpc("app_invite", {});
/** Telegram users share the bot's link; everybody else shares the web app's. */
export const inviteLink = code => (init || store.demo) && store.bot ? `https://t.me/${store.bot}?start=${code}` : `${location.origin}${location.pathname}?join=${code}`;
export const join = code => rpc("app_join", { p_code: code });
export const linkCode = () => rpc("app_link", {});
export async function setNotify(v) { await rpc("app_notify", { p_notify: v }); store.notify = v; }
export const chat = args => rpc("app_chat", args);
export const send = message => rpc("app_send", message);
export const unsend = id => rpc("app_unsend", { p_id: id });
export const pushOn = sub => rpc("app_push", { p_sub: sub });
export const pushOff = endpoint => rpc("app_push_off", { p_endpoint: endpoint });
export const saveZone = tz => rpc("app_tz", { p_tz: tz });
export const exportData = () => rpc("app_export", {});
export async function answer(text) { await rpc("app_answer", { p_text: text }); await load(); }
export const answers = () => rpc("app_answers", {});
/** Both throw ApiError; the rows arrive with the next load. */
export const spicyCards = (level = null) => rpc("app_spicy", { p_level: level });
export async function need(kind, text = "") { await rpc("app_need", { p_kind: kind, p_text: text }); await load(); }
export async function needReply(id, re) { await rpc("app_need_reply", { p_id: id, p_re: re }); await load(); }
export const letterText = id => rpc("app_letter", { p_id: id });
export const poll = (choice = null) => rpc("app_poll", { p_choice: choice });
export const recap = (from, to) => rpc("app_recap", { p_from: from, p_to: to });
/** The women's circles; name: the function without its app_ prefix. */
export const circle = (name, args = {}) => rpc("app_" + name, args);
export async function unpair() { await rpc("app_unpair", {}); if (!store.demo) await load(); }
function forget() { epoch++; docs = new Map(); since = 0; store.couple = ""; store.partner = null; }
export async function logOut() { if (init) await rpc("app_unlink", {}); else await signOut(); forget(); }
export async function erase(reason) { await rpc("app_erase", { p_reason: reason }); await signOut(); forget(); }
export const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
