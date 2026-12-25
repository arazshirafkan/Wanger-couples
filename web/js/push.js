// Notifications of the web app on this device (Web Push). Inside Telegram the bot does this job.
import { get, set } from "./i18n.js";
import { pushOff, pushOn, store } from "./store.js";
import { tg } from "./ui.js";

const usable = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const iPhone = () => /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const wanted = () => get("push") === "1";
/** "" when it can be turned on here, else the text key that says why not. */
export const pushProblem = () => tg()?.initData || (!store.push && !store.demo) ? "none" : usable() ? (Notification.permission === "denied" ? "pushDenied" : "") : iPhone() ? "pushIos" : "pushNo";
export const pushActive = () => usable() && wanted() && Notification.permission === "granted";

const bytes = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
async function subscribe() {
  const reg = await navigator.serviceWorker.register("sw.js");
  await navigator.serviceWorker.ready;
  const key = bytes(store.push);
  let sub = await reg.pushManager.getSubscription();
  const old = sub && new Uint8Array(sub.options.applicationServerKey || []);
  if (sub && (old.length !== key.length || old.some((b, i) => b !== key[i]))) { await sub.unsubscribe(); sub = null; }  // the server has new keys
  sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await pushOn(sub.toJSON());
}
/** Call from a tap. Returns false when the person said no. */
export async function enablePush() {
  if (await Notification.requestPermission() !== "granted") return false;
  if (!store.demo) await subscribe();
  set("push", "1");
  return true;
}
export async function disablePush() {
  set("push", null);
  const sub = usable() && await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (sub) { await pushOff(sub.endpoint).catch(() => {}); await sub.unsubscribe(); }
}
/** At every start: browsers may replace a subscription without telling. */
export function keepPush(onOpen) {
  if (!usable() || tg()?.initData) return;
  navigator.serviceWorker.addEventListener("message", e => { if (e.data?.go) onOpen(e.data.go); });
  if (pushActive() && store.push) subscribe().catch(e => console.warn("push", e.name));
}
