// Verifies Telegram initData on the server, then returns a one-time token the client exchanges
// for a REAL Supabase Auth session (supabase.auth.verifyOtp). RLS then uses auth.uid().
import { createClient } from "npm:@supabase/supabase-js@2";
const enc = new TextEncoder();
const MAX_AGE_S = 300;
const cors = { "Access-Control-Allow-Origin": Deno.env.get("ALLOWED_ORIGIN") ?? "null" /* fail closed: set your Pages origin */, "Access-Control-Allow-Headers": "content-type,apikey,authorization,x-client-info" };
async function hmac(key: Uint8Array, msg: string) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
}
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "content-type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const { initData } = await req.json();
    if (typeof initData !== "string" || initData.length > 4096) return json({ error: "bad_init_data" }, 401);
    const p = new URLSearchParams(initData);
    const hash = p.get("hash"); p.delete("hash");
    if (!hash) return json({ error: "bad_init_data" }, 401);
    const dcs = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
    const secret = await hmac(enc.encode("WebAppData"), Deno.env.get("BOT_TOKEN")!);
    const calc = hex(await hmac(secret, dcs));
    let diff = calc.length ^ hash.length;                       // constant-time compare
    for (let i = 0; i < calc.length; i++) diff |= calc.charCodeAt(i) ^ (hash.charCodeAt(i) || 0);
    if (diff !== 0) return json({ error: "bad_init_data" }, 401);
    const age = Math.floor(Date.now() / 1000) - Number(p.get("auth_date"));
    if (!(age >= 0 && age <= MAX_AGE_S)) return json({ error: "expired" }, 401);
    const u = JSON.parse(p.get("user") ?? "null");
    if (!u?.id) return json({ error: "no_user" }, 401);

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const email = `tg_${u.id}@telegram.invalid`;
    await admin.auth.admin.createUser({ email, email_confirm: true, app_metadata: { tg_id: u.id } }); // "already exists" is fine
    const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
    if (error || !data?.user) return json({ error: "link_failed" }, 500);
    // Refuse accounts we did not create (someone pre-registering this address). app_metadata is admin-only.
    if (data.user.app_metadata?.tg_id !== u.id) return json({ error: "account_conflict" }, 403);
    await admin.from("profiles").upsert({ id: data.user.id, tg_id: u.id, display_name: u.first_name ?? null }, { onConflict: "id", ignoreDuplicates: true });
    return json({ token_hash: data.properties.hashed_token, email });
  } catch (_e) { return json({ error: "server_error" }, 500); }
});
