// Google sign-in through Supabase Auth (OAuth with PKCE), without a library.
import { SUPABASE_KEY, SUPABASE_URL } from "../config.js";
import { get, set } from "./i18n.js";

const BASE = SUPABASE_URL.replace(/\/$/, "") + "/auth/v1/";
const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const read = () => { try { return JSON.parse(get("session")); } catch { return null; } };
export const signedIn = () => !!read();

async function api(path, body, token) {
  let r;
  try {
    r = await fetch(BASE + path, { method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(20000),
      headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY, ...(token && { Authorization: "Bearer " + token }) } });
  } catch { throw new Error("offline"); }
  if (r.ok) return r.json().catch(() => null);
  throw new Error(r.status >= 500 || r.status === 429 ? "offline" : "google_required");
}
const keep = s => set("session", JSON.stringify({ access: s.access_token, refresh: s.refresh_token, until: Date.now() + s.expires_in * 1000 }));

/** Leaves for Google and comes back to this page with ?code=… */
export async function signIn() {
  const verifier = b64(crypto.getRandomValues(new Uint8Array(48)));
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  set("verifier", verifier);
  location.assign(BASE + "authorize?" + new URLSearchParams({
    provider: "google", redirect_to: location.origin + location.pathname, code_challenge: b64(new Uint8Array(hash)), code_challenge_method: "s256",
    prompt: "select_account" }));
}
/** After the return from Google. True when signed in, false when it failed, null when this is not a return. */
export async function finishSignIn(q) {
  const code = q.get("code"), verifier = get("verifier");
  if (!code) return q.has("error") ? false : null;
  set("verifier", null);  // a code works once
  if (!verifier) return signedIn();
  try { keep(await api("token?grant_type=pkce", { auth_code: code, code_verifier: verifier })); return true; }
  catch (e) { console.error(e); return false; }
}

/** A valid access token, or null when nobody is signed in. force: the server refused the current one. */
export async function token(force) {
  const s = read();
  if (!s) return null;
  if (!force && s.until > Date.now() + 60000) return s.access;
  const renew = async () => {
    const now = read();  // another tab may have renewed it in the meantime
    if (!now) return null;
    if (now.access !== s.access) return now.access;
    try { keep(await api("token?grant_type=refresh_token", { refresh_token: now.refresh })); }
    catch (e) { if (e.message === "google_required") set("session", null); throw e; }
    return read()?.access ?? null;
  };
  return navigator.locks ? navigator.locks.request("session", renew) : renew();
}
export async function signOut() {
  const s = read();
  set("session", null);
  if (s) await api("logout?scope=local", {}, s.access).catch(() => {});
}
