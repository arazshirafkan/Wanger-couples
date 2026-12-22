import { createClient } from "npm:@supabase/supabase-js@2";
import { deriveTelegramSecret, hmacSha256, isTelegramAccountBound } from "./telegram-hmac.ts";

const enc = new TextEncoder();
const MAX_AGE_SECONDS = 300;
const MAX_BODY_BYTES = 12_000;
const AUTH_RATE_LIMIT = 10;
const AUTH_CONTRACT_VERSION = "wanger-tg-auth-v1";

function requiredEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function corsHeaders(origin: string): HeadersInit {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, apikey, authorization",
    "Vary": "Origin",
  };
}

function response(body: unknown, status: number, origin: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function safeEqualHex(a: string, b: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(b) || a.length !== b.length) return false;
  const left = a.toLowerCase();
  const right = b.toLowerCase();
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

async function readBodyWithLimit(req: Request): Promise<string | null> {
  if (!req.body) return null;
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new RangeError("request_too_large");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

Deno.serve(async (req: Request) => {
  let allowedOrigin: string;
  try {
    allowedOrigin = new URL(requiredEnv("ALLOWED_ORIGIN")).origin;
  } catch {
    return new Response("Server configuration error", { status: 500 });
  }

  const origin = req.headers.get("origin");
  if (!origin || origin !== allowedOrigin) {
    return new Response("Forbidden origin", { status: 403 });
  }
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(allowedOrigin) });
  }
  if (req.method !== "POST") {
    return response({ error: "method_not_allowed" }, 405, allowedOrigin);
  }
  const contentType = req.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    return response({ error: "unsupported_media_type" }, 415, allowedOrigin);
  }

  let diagnosticStage = "request_validation";
  const diagnosticId = crypto.randomUUID();
  try {
    let rawBody: string | null;
    try {
      rawBody = await readBodyWithLimit(req);
    } catch (error) {
      if (error instanceof RangeError && error.message === "request_too_large") {
        return response({ error: "request_too_large" }, 413, allowedOrigin);
      }
      return response({ error: "bad_request" }, 400, allowedOrigin);
    }
    if (rawBody === null) return response({ error: "bad_request" }, 400, allowedOrigin);

    const body = JSON.parse(rawBody);
    if (typeof body?.initData !== "string" || body.initData.length === 0) {
      return response({ error: "bad_request" }, 400, allowedOrigin);
    }

    const params = new URLSearchParams(body.initData);
    const entries = [...params.entries()];
    if (entries.length > 20 || new Set(entries.map(([key]) => key)).size !== entries.length) {
      return response({ error: "bad_init_data" }, 401, allowedOrigin);
    }

    const receivedHash = params.get("hash") ?? "";
    params.delete("hash");
    const authDate = Number(params.get("auth_date"));
    if (!Number.isInteger(authDate)) {
      return response({ error: "bad_init_data" }, 401, allowedOrigin);
    }

    const dataCheckString = [...params.entries()]
      .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
      .map(([key, value]) => `${key}=${value}`)
      .join("\n");
    const secret = await deriveTelegramSecret(requiredEnv("BOT_TOKEN"));
    const calculatedHash = toHex(await hmacSha256(secret, dataCheckString));
    if (!safeEqualHex(calculatedHash, receivedHash)) {
      return response({ error: "bad_init_data" }, 401, allowedOrigin);
    }

    const age = Math.floor(Date.now() / 1000) - authDate;
    if (age < 0 || age > MAX_AGE_SECONDS) {
      return response({ error: "expired_init_data" }, 401, allowedOrigin);
    }

    let telegramUser: { id?: number; first_name?: string };
    try {
      telegramUser = JSON.parse(params.get("user") ?? "null");
    } catch {
      return response({ error: "bad_user" }, 401, allowedOrigin);
    }
    if (typeof telegramUser?.id !== "number" || !Number.isSafeInteger(telegramUser.id) || telegramUser.id <= 0) {
      return response({ error: "bad_user" }, 401, allowedOrigin);
    }

    diagnosticStage = "create_admin_client";
    const admin = createClient(
      requiredEnv("PROJECT_URL"),
      requiredEnv("SERVICE_ROLE_KEY"),
      { auth: { autoRefreshToken: false, persistSession: false } },
    );
    diagnosticStage = "rate_limit_rpc";
    const rateLimit = await admin.rpc("consume_telegram_auth_rate_limit", {
      p_tg_id: telegramUser.id,
      p_limit: AUTH_RATE_LIMIT,
    });
    if (rateLimit.error) {
      console.error("tg-auth database operation failed", { stage: diagnosticStage, code: rateLimit.error.code ?? "unknown" });
      return response({ error: "auth_temporarily_unavailable", diagnostic: { stage: diagnosticStage, code: rateLimit.error.code ?? "unknown" } }, 503, allowedOrigin);
    }
    if (rateLimit.data !== true) {
      return response({ error: "rate_limited" }, 429, allowedOrigin);
    }

    diagnosticStage = "nonce_hash";
    const initDataHash = toHex(new Uint8Array(await crypto.subtle.digest(
      "SHA-256", enc.encode(body.initData),
    )));
    diagnosticStage = "nonce_insert";
    const { error: replayError } = await admin.from("telegram_auth_nonces").insert({
      init_data_hash: initDataHash,
      tg_id: telegramUser.id,
      auth_date: new Date(authDate * 1000).toISOString(),
    });
    if (replayError?.code === "23505") {
      return response({ error: "init_data_replayed" }, 409, allowedOrigin);
    }
    if (replayError) {
      console.error("tg-auth database operation failed", { stage: diagnosticStage, code: replayError.code ?? "unknown" });
      return response({ error: "auth_temporarily_unavailable", diagnostic: { stage: diagnosticStage, code: replayError.code ?? "unknown" } }, 503, allowedOrigin);
    }

    // Reserve this signed Telegram launch before creating any Supabase auth link.
    // The unique hash makes concurrent replays race-safe: only one request proceeds.
    // If account setup fails after reservation, reopen the Mini App to obtain
    // fresh Telegram initData rather than replaying this launch payload.
    diagnosticStage = "create_auth_user";
    const email = `tg_${telegramUser.id}@telegram.invalid`;
    const { error: createError } = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      // app_metadata is admin-controlled; user_metadata is editable by the account owner.
      app_metadata: { telegram_tg_id: telegramUser.id },
    });
    if (
      createError &&
      createError.code !== "email_exists" &&
      createError.code !== "user_already_exists"
    ) {
      return response({ error: "account_setup_failed" }, 500, allowedOrigin);
    }

    diagnosticStage = "generate_magic_link";
    const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
    if (error || !data?.user || !data.properties?.hashed_token) {
      return response({ error: "session_issue_failed" }, 500, allowedOrigin);
    }

    if (!isTelegramAccountBound(data.user, email, telegramUser.id)) {
      return response({ error: "account_binding_conflict" }, 409, allowedOrigin);
    }

    diagnosticStage = "profile_lookup";
    const { data: existingProfile, error: lookupError } = await admin
      .from("profiles")
      .select("tg_id")
      .eq("id", data.user.id)
      .maybeSingle();
    if (lookupError) {
      return response({ error: "profile_setup_failed" }, 500, allowedOrigin);
    }
    if (
      existingProfile &&
      String(existingProfile.tg_id) !== String(telegramUser.id)
    ) {
      return response({ error: "account_binding_conflict" }, 409, allowedOrigin);
    }

    diagnosticStage = "profile_upsert";
    const { error: profileError } = await admin.from("profiles").upsert({
      id: data.user.id,
      tg_id: telegramUser.id,
      display_name: (telegramUser.first_name ?? "").slice(0, 60) || null,
    }, { onConflict: "id" });
    if (profileError) {
      return response({ error: "profile_setup_failed" }, 500, allowedOrigin);
    }

    console.info("tg-auth response issued", {
      diagnostic_id: diagnosticId,
      auth_contract: AUTH_CONTRACT_VERSION,
      token_hash_type: typeof data.properties.hashed_token,
      token_hash_length: data.properties.hashed_token.length,
      verify_type: data.properties.verification_type,
    });
    return response({
      auth_contract: AUTH_CONTRACT_VERSION,
      diagnostic_id: diagnosticId,
      token_hash: data.properties.hashed_token,
      email,
      verify_type: data.properties.verification_type,
    }, 200, allowedOrigin);
  } catch (error) {
    console.error("tg-auth unexpected failure", {
      stage: diagnosticStage,
      error_name: error instanceof Error ? error.name : "UnknownError",
    });
    return response({ error: "server_error" }, 500, allowedOrigin);
  }
});
