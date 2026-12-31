import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSupabaseConfig, renderConfig } from "../scripts/build_web_config.mjs";

const validModern = {
  SUPABASE_URL: "https://example-project.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_example_public_key"
};

function legacyKey(role) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return encode({ alg: "HS256", typ: "JWT" }) + "." +
    encode({ role, iss: "supabase" }) + ".signature";
}

test("accepts HTTPS URL and modern publishable key", () => {
  assert.deepEqual(normalizeSupabaseConfig(validModern), {
    SUPABASE_URL: validModern.SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY: validModern.SUPABASE_PUBLISHABLE_KEY
  });
});

test("accepts a legacy anon key for compatibility", () => {
  assert.equal(normalizeSupabaseConfig({
    SUPABASE_URL: validModern.SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY: legacyKey("anon")
  }).SUPABASE_URL, validModern.SUPABASE_URL);
});

test("rejects a service-role JWT", () => {
  assert.throws(() => normalizeSupabaseConfig({
    SUPABASE_URL: validModern.SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY: legacyKey("service_role")
  }), /service-role key is forbidden/);
});

test("rejects a Supabase secret key", () => {
  assert.throws(() => normalizeSupabaseConfig({
    SUPABASE_URL: validModern.SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY: "sb_secret_not_for_browser"
  }), /service-role key is forbidden/);
});

test("rejects missing configuration by default", () => {
  assert.throws(() => normalizeSupabaseConfig({}), /are required/);
});

test("allows an explicitly unconfigured preview without inventing credentials", () => {
  assert.deepEqual(normalizeSupabaseConfig({ ALLOW_UNCONFIGURED_BUILD: "true" }), {
    SUPABASE_URL: "",
    SUPABASE_PUBLISHABLE_KEY: ""
  });
  assert.throws(() => normalizeSupabaseConfig({
    ALLOW_UNCONFIGURED_BUILD: "true",
    SUPABASE_URL: "https://example-project.supabase.co"
  }), /are required/);
});

test("rejects non-HTTPS project URLs", () => {
  assert.throws(() => normalizeSupabaseConfig({
    SUPABASE_URL: "http://example-project.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: validModern.SUPABASE_PUBLISHABLE_KEY
  }), /HTTPS/);
});

test("rejects URL credentials and non-root paths", () => {
  assert.throws(() => normalizeSupabaseConfig({
    SUPABASE_URL: "https://user:pass@example-project.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: validModern.SUPABASE_PUBLISHABLE_KEY
  }), /clean HTTPS/);
  assert.throws(() => normalizeSupabaseConfig({
    SUPABASE_URL: "https://example-project.supabase.co/custom",
    SUPABASE_PUBLISHABLE_KEY: validModern.SUPABASE_PUBLISHABLE_KEY
  }), /clean HTTPS/);
});

test("generated config contains only the two public settings", () => {
  const output = renderConfig(validModern);
  assert.match(output, /window\.WANGER_CONFIG = Object\.freeze/);
  assert.match(output, /SUPABASE_URL/);
  assert.match(output, /SUPABASE_PUBLISHABLE_KEY/);
  assert.doesNotMatch(output, /SERVICE_ROLE|sb_secret_/);
});
