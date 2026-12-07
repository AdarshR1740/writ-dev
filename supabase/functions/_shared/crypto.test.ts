// Run with: deno test --allow-env supabase/functions/_shared/
import assert from "node:assert/strict";
import { UserError } from "./cors.ts";
import { currentKeyVersion, decrypt, encrypt } from "./crypto.ts";

const key = (fill: number) => btoa(String.fromCharCode(...new Uint8Array(32).fill(fill)));

/** Run a test with these environment values, then put every one back as it was. */
async function withEnv(values: Record<string, string | undefined>, fn: () => Promise<void> | void) {
  const before = Object.fromEntries(Object.keys(values).map((k) => [k, Deno.env.get(k)]));
  for (const [k, v] of Object.entries(values)) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
  try {
    await fn();
  } finally {
    for (const [k, v] of Object.entries(before)) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
  }
}

// The key cache is per version for the life of the process, so each test uses a version number of its own.

Deno.test("currentKeyVersion: defaults to 1 and reads a whole number", async () => {
  await withEnv({ KEY_ENCRYPTION_VERSION: undefined }, () => assert.equal(currentKeyVersion(), 1));
  await withEnv({ KEY_ENCRYPTION_VERSION: "3" }, () => assert.equal(currentKeyVersion(), 3));
});

Deno.test("currentKeyVersion: refuses zero, a fraction and text, as a setup error", async () => {
  for (const bad of ["0", "1.5", "abc", "-1"]) {
    await withEnv({ KEY_ENCRYPTION_VERSION: bad }, () => {
      assert.throws(() => currentKeyVersion(), (e) => e instanceof UserError && /KEY_ENCRYPTION_VERSION/.test(e.message), bad);
    });
  }
});

Deno.test("encrypt and decrypt: a secret comes back, and the version is recorded", async () => {
  await withEnv({ KEY_ENCRYPTION_VERSION: "11", KEY_ENCRYPTION_SECRET_V11: key(7) }, async () => {
    const e = await encrypt("sk-secret-value");
    assert.equal(e.key_version, 11);
    assert.ok(!e.ciphertext.includes("sk-secret-value"));
    assert.equal(await decrypt(e.ciphertext, e.iv, e.key_version), "sk-secret-value");
  });
});

Deno.test("encrypt: the same text gives a different iv and ciphertext each time", async () => {
  await withEnv({ KEY_ENCRYPTION_VERSION: "12", KEY_ENCRYPTION_SECRET_V12: key(8) }, async () => {
    const a = await encrypt("same");
    const b = await encrypt("same");
    assert.notEqual(a.iv, b.iv);
    assert.notEqual(a.ciphertext, b.ciphertext);
  });
});

Deno.test("decrypt: an older version still reads while a newer one writes", async () => {
  await withEnv({ KEY_ENCRYPTION_VERSION: "13", KEY_ENCRYPTION_SECRET_V13: key(9) }, async () => {
    const old = await encrypt("old secret");
    await withEnv({ KEY_ENCRYPTION_VERSION: "14", KEY_ENCRYPTION_SECRET_V14: key(10), KEY_ENCRYPTION_SECRET_V13: key(9) }, async () => {
      assert.equal((await encrypt("new")).key_version, 14);
      assert.equal(await decrypt(old.ciphertext, old.iv, 13), "old secret");
    });
  });
});

Deno.test("decrypt: the wrong key version fails and does not return text", async () => {
  await withEnv({ KEY_ENCRYPTION_VERSION: "15", KEY_ENCRYPTION_SECRET_V15: key(1), KEY_ENCRYPTION_SECRET_V16: key(2) }, async () => {
    const e = await encrypt("x");
    await assert.rejects(decrypt(e.ciphertext, e.iv, 16));
  });
});

Deno.test("decrypt: changed ciphertext is refused", async () => {
  await withEnv({ KEY_ENCRYPTION_VERSION: "17", KEY_ENCRYPTION_SECRET_V17: key(3) }, async () => {
    const e = await encrypt("hello");
    const bytes = Uint8Array.from(atob(e.ciphertext), (c) => c.charCodeAt(0));
    bytes[0] ^= 1;
    await assert.rejects(decrypt(btoa(String.fromCharCode(...bytes)), e.iv, 17));
  });
});

Deno.test("key setup: a missing key names the setting, never a key", async () => {
  await withEnv({ KEY_ENCRYPTION_VERSION: "18", KEY_ENCRYPTION_SECRET_V18: undefined }, async () => {
    await assert.rejects(encrypt("x"), (e) => e instanceof UserError && /KEY_ENCRYPTION_SECRET_V18 isn't set/.test(e.message));
  });
});

Deno.test("key setup: a key that is not 32 bytes of base64 is refused", async () => {
  await withEnv({ KEY_ENCRYPTION_VERSION: "19", KEY_ENCRYPTION_SECRET_V19: btoa("too short") }, async () => {
    await assert.rejects(encrypt("x"), (e) => e instanceof UserError && /32 random bytes/.test(e.message));
  });
  await withEnv({ KEY_ENCRYPTION_VERSION: "20", KEY_ENCRYPTION_SECRET_V20: "%%% not base64 %%%" }, async () => {
    await assert.rejects(encrypt("x"), (e) => e instanceof UserError && /32 random bytes/.test(e.message));
  });
});

Deno.test("key setup: version 1 reads KEY_ENCRYPTION_SECRET", async () => {
  await withEnv({ KEY_ENCRYPTION_SECRET: key(5) }, async () => {
    const e = await encrypt("v1");
    assert.equal(e.key_version, 1);
    assert.equal(await decrypt(e.ciphertext, e.iv), "v1");
  });
});
