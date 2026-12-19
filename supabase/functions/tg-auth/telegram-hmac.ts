const encoder = new TextEncoder();

/** HMAC-SHA256 used by Telegram Mini App initData verification. */
export async function hmacSha256(key: Uint8Array, message: string): Promise<Uint8Array> {
  const keyBytes = new Uint8Array(key);
  const messageBytes = encoder.encode(message);
  const imported = await crypto.subtle.importKey(
    "raw",
    keyBytes.buffer,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", imported, messageBytes.buffer);
  return new Uint8Array(signature);
}

/** Derive the Telegram WebAppData secret from the bot token. */
export function deriveTelegramSecret(botToken: string): Promise<Uint8Array> {
  return hmacSha256(encoder.encode("WebAppData"), botToken);
}
