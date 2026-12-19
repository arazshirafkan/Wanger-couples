const enc = new TextEncoder();
function assertEquals(actual: string, expected: string, label: string) {
  if (actual !== expected) throw new Error(`${label}: expected ${expected}, got ${actual}`);
}
function assertNotEquals(actual: string, unexpected: string, label: string) {
  if (actual === unexpected) throw new Error(`${label}: unexpectedly matched ${unexpected}`);
}
async function hmac(key: Uint8Array, message: string): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, enc.encode(message)));
}
function hex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const token = "5768337691:AAH5YkoiEuPk8-FZa32hStHTqXiLPtAEhx8";
const expectedSecret = "a5c609aa52f63cb5e6d8ceb6e4138726ea82bbc36bb786d64482d445ea38ee5f";
const expectedHash = "c501b71e775f74ce10e377dea85a7ea24ecd640b223ea86dfe453e0eaed2e2b2";

Deno.test("official Telegram bot-token HMAC vector", async () => {
  assertEquals(hex(await hmac(enc.encode("WebAppData"), token)), expectedSecret, "secret key");
});
Deno.test("official Telegram initData HMAC vector", async () => {
  const secret = await hmac(enc.encode("WebAppData"), token);
  const data = 'auth_date=1662771648\nquery_id=AAHdF6IQAAAAAN0XohDhrOrc\nuser={"id":279058397,"first_name":"Vladislav","last_name":"Kibenko","username":"vdkfrost","language_code":"ru","is_premium":true}';
  assertEquals(hex(await hmac(secret, data)), expectedHash, "initData hash");
});
Deno.test("reversed HMAC key order is rejected by official vector", async () => {
  assertNotEquals(hex(await hmac(enc.encode(token), "WebAppData")), expectedSecret, "reversed secret");
});
