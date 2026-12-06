#!/usr/bin/env node
// Re-encrypts stored secrets (AI provider keys, WordPress application passwords) with a new key version.
// Plain Node, no packages. Read the steps in SECURITY.md first.
//
//   node scripts/reencrypt-keys.mjs --to 2            show what would change (a dry run, changes nothing)
//   node scripts/reencrypt-keys.mjs --to 2 --apply    do it
//   node scripts/reencrypt-keys.mjs --self-test       check the crypto code with throwaway keys (no database)
//
// Needs: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and the key for every version involved:
//   KEY_ENCRYPTION_SECRET (version 1), KEY_ENCRYPTION_SECRET_V2 (version 2), and so on.
// It never prints a key, a secret or a ciphertext. Each row is changed only if it is still on the version we read.

import { webcrypto as crypto } from "node:crypto";

const TABLES = [
  { table: "provider_key_secrets", id: "key_id" },
  { table: "publishing_target_secrets", id: "target_id" },
];

const b64 = (bytes) => Buffer.from(bytes).toString("base64");
const unb64 = (s) => new Uint8Array(Buffer.from(s, "base64"));

export function keyName(version) {
  return version === 1 ? "KEY_ENCRYPTION_SECRET" : `KEY_ENCRYPTION_SECRET_V${version}`;
}

export async function importKey(env, version) {
  const name = keyName(version);
  const raw = env[name];
  if (!raw) throw new Error(`${name} is not set.`);
  const bytes = unb64(raw.trim());
  if (bytes.length !== 32) throw new Error(`${name} must be 32 random bytes, base64-encoded.`);
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function decryptWith(key, ciphertext, iv) {
  const out = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, key, unb64(ciphertext));
  return new TextDecoder().decode(out);
}

export async function encryptWith(key, plain) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const out = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plain));
  return { ciphertext: b64(new Uint8Array(out)), iv: b64(iv) };
}

async function selfTest() {
  const make = () => b64(crypto.getRandomValues(new Uint8Array(32)));
  const env = { KEY_ENCRYPTION_SECRET: make(), KEY_ENCRYPTION_SECRET_V2: make() };
  const k1 = await importKey(env, 1);
  const k2 = await importKey(env, 2);
  const first = await encryptWith(k1, "sk-test-value");
  const moved = await encryptWith(k2, await decryptWith(k1, first.ciphertext, first.iv));
  if ((await decryptWith(k2, moved.ciphertext, moved.iv)) !== "sk-test-value") throw new Error("round trip failed");
  let refused = false;
  try { await decryptWith(k1, moved.ciphertext, moved.iv); } catch { refused = true; }
  if (!refused) throw new Error("the old key must not open a re-encrypted secret");
  console.log("self-test passed: re-encrypting moves a secret to the new key, and the old key no longer opens it.");
}

async function rest(env, path, init = {}) {
  const res = await fetch(`${env.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path.split("?")[0]} failed: ${res.status}`);
  return res.json();
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--self-test")) return selfTest();
  const toIdx = args.indexOf("--to");
  const target = Number(toIdx >= 0 ? args[toIdx + 1] : NaN);
  if (!Number.isInteger(target) || target < 1) throw new Error("Say the version to move to, for example: --to 2");
  const apply = args.includes("--apply");
  const env = process.env;
  for (const k of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) if (!env[k]) throw new Error(`${k} is not set.`);
  const keys = new Map();
  const keyFor = async (v) => { if (!keys.has(v)) keys.set(v, await importKey(env, v)); return keys.get(v); };
  const toKey = await keyFor(target);

  let moved = 0, current = 0, failed = 0;
  for (const { table, id } of TABLES) {
    const rows = await rest(env, `${table}?select=${id},ciphertext,iv,key_version`);
    for (const row of rows) {
      if (row.key_version === target) { current++; continue; }
      try {
        const plain = await decryptWith(await keyFor(row.key_version), row.ciphertext, row.iv);
        if (!apply) { moved++; continue; }
        const next = await encryptWith(toKey, plain);
        const done = await rest(env, `${table}?${id}=eq.${row[id]}&key_version=eq.${row.key_version}`, {
          method: "PATCH",
          body: JSON.stringify({ ...next, key_version: target }),
        });
        if (done.length === 1) moved++; else failed++;
      } catch {
        failed++;
        console.error(`could not re-encrypt a row in ${table} (version ${row.key_version}); left unchanged`);
      }
    }
  }
  console.log(`${apply ? "re-encrypted" : "would re-encrypt"}: ${moved}; already on version ${target}: ${current}; failed: ${failed}`);
  if (failed) process.exitCode = 1;
  if (!apply && moved) console.log("This was a dry run. Add --apply to make the change.");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
