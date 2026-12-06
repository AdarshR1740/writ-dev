import { UserError } from "./cors.ts";

// AES-256-GCM encryption for provider API keys and WordPress application passwords.
// Each key must be 32 random bytes, base64-encoded (scripts/dev.sh makes KEY_ENCRYPTION_SECRET locally).
// Keys never leave the server.

function b64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}
function unb64(s: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

// Key rotation: version 1 is KEY_ENCRYPTION_SECRET (the original name). Version n (2 or more) is
// KEY_ENCRYPTION_SECRET_V<n>. KEY_ENCRYPTION_VERSION says which version new secrets are made with (default 1).
// Each stored secret records its version, so old and new secrets can both be read while keys are re-encrypted.
const cached = new Map<number, CryptoKey>();

/** The key version used for new secrets. */
export function currentKeyVersion(): number {
  const n = Number(Deno.env.get("KEY_ENCRYPTION_VERSION") ?? "1");
  if (!Number.isInteger(n) || n < 1) {
    throw new UserError("Server setup: KEY_ENCRYPTION_VERSION must be a whole number, 1 or more.", 500);
  }
  return n;
}

async function key(version: number): Promise<CryptoKey> {
  const hit = cached.get(version);
  if (hit) return hit;
  const name = version === 1 ? "KEY_ENCRYPTION_SECRET" : `KEY_ENCRYPTION_SECRET_V${version}`;
  const raw = Deno.env.get(name);
  // Setup problems are shown in full: they name a setting, never a key.
  if (!raw) {
    throw new UserError(`Server setup: ${name} isn't set for the functions. Locally, stop the app and run ./scripts/dev.sh again; on Supabase, set it with \`supabase secrets set\`.`, 500);
  }
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = unb64(raw.trim());
  } catch {
    bytes = new Uint8Array(0);
  }
  if (bytes.length !== 32) throw new UserError(`Server setup: ${name} must be 32 random bytes, base64-encoded.`, 500);
  const imported = await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  cached.set(version, imported);
  return imported;
}

export async function encrypt(plain: string): Promise<{ ciphertext: string; iv: string; key_version: number }> {
  const version = currentKeyVersion();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const out = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(version), new TextEncoder().encode(plain));
  return { ciphertext: b64(new Uint8Array(out)), iv: b64(iv), key_version: version };
}

export async function decrypt(ciphertext: string, iv: string, keyVersion = 1): Promise<string> {
  const out = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await key(keyVersion), unb64(ciphertext));
  return new TextDecoder().decode(out);
}
