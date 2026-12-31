import { deriveTelegramSecret, hmacSha256, isTelegramAccountBound } from "./telegram-hmac.ts";

function assertEquals(actual: string, expected: string, label: string) {
  if (actual !== expected) throw new Error(`${label}: expected ${expected}, got ${actual}`);
}
function assertNotEquals(actual: string, unexpected: string, label: string) {
  if (actual === unexpected) throw new Error(`${label}: unexpectedly matched ${unexpected}`);
}
function hex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const token = "5768337691:AAH5YkoiEuPk8-FZa32hStHTqXiLPtAEhx8";
const expectedSecret = "a5c609aa52f63cb5e6d8ceb6e4138726ea82bbc36bb786d64482d445ea38ee5f";
const expectedHash = "c501b71e775f74ce10e377dea85a7ea24ecd640b223ea86dfe453e0eaed2e2b2";

Deno.test("production helper derives Telegram WebAppData secret", async () => {
  assertEquals(hex(await deriveTelegramSecret(token)), expectedSecret, "secret key");
});
Deno.test("production helper validates official Telegram initData vector", async () => {
  const secret = await deriveTelegramSecret(token);
  const data = 'auth_date=1662771648\nquery_id=AAHdF6IQAAAAAN0XohDhrOrc\nuser={"id":279058397,"first_name":"Vladislav","last_name":"Kibenko","username":"vdkfrost","language_code":"ru","is_premium":true}';
  assertEquals(hex(await hmacSha256(secret, data)), expectedHash, "initData hash");
});
Deno.test("reversed HMAC key order does not match official vector", async () => {
  const encoder = new TextEncoder();
  assertNotEquals(hex(await hmacSha256(encoder.encode(token), "WebAppData")), expectedSecret, "reversed secret");
});


Deno.test("account binding trusts only admin-controlled app_metadata", () => {
  const email = "tg_12345@telegram.invalid";
  const valid = { email, app_metadata: { telegram_tg_id: 12345 } };
  if (!isTelegramAccountBound(valid, email, 12345)) {
    throw new Error("valid admin-controlled Telegram binding was rejected");
  }
  const userMetadataOnly = {
    email,
    user_metadata: { tg_id: 12345 },
    app_metadata: {},
  };
  if (isTelegramAccountBound(userMetadataOnly, email, 12345)) {
    throw new Error("user-editable metadata was incorrectly trusted");
  }
  if (isTelegramAccountBound(valid, "tg_99999@telegram.invalid", 12345)) {
    throw new Error("mismatched email was accepted");
  }
  if (isTelegramAccountBound(
    { email, app_metadata: { telegram_tg_id: "12345" } },
    email,
    12345,
  )) {
    throw new Error("string Telegram ID was accepted");
  }
  if (isTelegramAccountBound(
    { email, app_metadata: { telegram_tg_id: 99999 } },
    email,
    12345,
  )) {
    throw new Error("mismatched Telegram ID was accepted");
  }
});
