const encoder = new TextEncoder();

function base64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export function randomNonce(): string {
  return base64(crypto.getRandomValues(new Uint8Array(32)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

export async function hashNonce(value: string): Promise<string> {
  return base64(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", encoder.encode(value)),
    ),
  );
}

export function decodeKey(value: string): Uint8Array<ArrayBuffer> {
  const bytes = Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
  if (bytes.length !== 32) throw new Error("Invalid encryption key");
  return bytes;
}

async function importKey(value: string) {
  return crypto.subtle.importKey("raw", decodeKey(value), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

// Bind ciphertext to its owner and seller to prevent swapping database rows.
export async function encryptTokens(
  value: unknown,
  key: string,
  owner: string,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(owner) },
    await importKey(key),
    encoder.encode(JSON.stringify(value)),
  );
  return `v1.${base64(iv)}.${base64(new Uint8Array(ciphertext))}`;
}

// Server-only primitive for future API/refresh adapters. Never returned by routes.
export async function decryptTokens(
  value: string,
  key: string,
  owner: string,
): Promise<unknown> {
  const [version, iv, ciphertext] = value.split(".");
  if (version !== "v1" || !iv || !ciphertext)
    throw new Error("Invalid token envelope");
  const plaintext = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: Uint8Array.from(atob(iv), (c) => c.charCodeAt(0)),
      additionalData: encoder.encode(owner),
    },
    await importKey(key),
    Uint8Array.from(atob(ciphertext), (c) => c.charCodeAt(0)),
  );
  return JSON.parse(new TextDecoder().decode(plaintext));
}
