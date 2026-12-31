#!/usr/bin/env node
/**
 * Generate the public browser configuration for a static Cloudflare Pages build.
 * Only a Supabase publishable key (or legacy anon key) is accepted.
 * Never pass a service-role or Supabase secret key to this script.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function legacyJwtRole(value) {
  const parts = value.split(".");
  if (parts.length !== 3) return null;
  try {
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return typeof claims.role === "string" ? claims.role : null;
  } catch {
    return null;
  }
}

export function normalizeSupabaseConfig(env) {
  const rawUrl = typeof env.SUPABASE_URL === "string" ? env.SUPABASE_URL.trim() : "";
  const key = typeof env.SUPABASE_PUBLISHABLE_KEY === "string"
    ? env.SUPABASE_PUBLISHABLE_KEY.trim()
    : "";

  if (!rawUrl || !key) {
    if (env.ALLOW_UNCONFIGURED_BUILD === "true" && !rawUrl && !key) {
      return { SUPABASE_URL: "", SUPABASE_PUBLISHABLE_KEY: "" };
    }
    throw new Error("SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are required.");
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("SUPABASE_URL must be a valid absolute HTTPS URL.");
  }
  if (parsed.protocol !== "https:" || !parsed.hostname ||
      parsed.username || parsed.password || parsed.search || parsed.hash ||
      (parsed.pathname !== "/" && parsed.pathname !== "")) {
    throw new Error("SUPABASE_URL must be a clean HTTPS project URL without credentials, path, query or fragment.");
  }

  const role = legacyJwtRole(key);
  if (key.startsWith("sb_secret_") || role === "service_role") {
    throw new Error("A Supabase secret/service-role key is forbidden in browser configuration.");
  }
  if (!key.startsWith("sb_publishable_") && role !== "anon") {
    throw new Error("SUPABASE_PUBLISHABLE_KEY must be an sb_publishable_ key or a legacy anon key.");
  }

  return {
    SUPABASE_URL: parsed.origin,
    SUPABASE_PUBLISHABLE_KEY: key
  };
}

export function renderConfig(env) {
  const config = normalizeSupabaseConfig(env);
  const serialized = JSON.stringify(config).replace(/</g, "\\u003c");
  return [
    "// Generated at build time. Do not edit or commit this file.",
    "window.WANGER_CONFIG = Object.freeze(" + serialized + ");",
    ""
  ].join("\n");
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  try {
    const output = path.join(ROOT, "web", "config.js");
    fs.writeFileSync(output, renderConfig(process.env), { encoding: "utf8", mode: 0o644 });
    console.log("Generated web/config.js. Supabase configuration validated; values were not printed.");
  } catch (error) {
    console.error("Frontend configuration build failed: " + error.message);
    process.exitCode = 1;
  }
}
