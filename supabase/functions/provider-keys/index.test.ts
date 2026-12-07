// Run with: deno test --allow-env --allow-net=127.0.0.1 --allow-read=supabase/functions supabase/functions/provider-keys/
import assert from "node:assert/strict";
import { arg, asked, call, COMPANY, jsonResponse, loadHandler, post, type Query, type Reply, signIn, stubFetch, useFakeDb, USER } from "../_shared/test-harness.ts";
import { decrypt } from "../_shared/crypto.ts";

const handler = await loadHandler(new URL("./index.ts", import.meta.url).href);
const KEY = "sk-test-0123456789abcdefghij";
const role = (r: string) => (q: Query): Reply | void => (q.table === "memberships" ? { data: { role: r } } : undefined);

Deno.test("provider-keys: only an editor may use it", async () => {
  signIn(USER);
  useFakeDb(role("member"));
  const r = await call(handler, post({ action: "remove", company_id: COMPANY, provider: "openai" }));
  assert.equal(r.status, 403);
  assert.equal(r.body.error, "Only editors can do this.");
});

Deno.test("provider-keys: an owner passes the editor check", async () => {
  signIn(USER);
  useFakeDb(role("owner"));
  const r = await call(handler, post({ action: "remove", company_id: COMPANY, provider: "openai" }));
  assert.notEqual(r.status, 403);
});

Deno.test("provider-keys: a call with no provider, or an unknown action, is refused", async () => {
  signIn(USER);
  useFakeDb(role("editor"));
  assert.match(String((await call(handler, post({ action: "save", company_id: COMPANY }))).body.error), /Choose a provider/);
  assert.match(String((await call(handler, post({ company_id: COMPANY, provider: "openai" }))).body.error), /Unknown action/);
  assert.equal((await call(handler, post({ action: "delete_everything", company_id: COMPANY, provider: "openai" }))).body.field, "action");
});

Deno.test("provider-keys save: a short key is refused before any provider is asked", async () => {
  signIn(USER);
  useFakeDb(role("editor"));
  const net = stubFetch(() => jsonResponse({}));
  try {
    const r = await call(handler, post({ action: "save", company_id: COMPANY, provider: "openai", api_key: "short" }));
    assert.equal(r.status, 400);
    assert.match(String(r.body.error), /complete API key/);
    assert.equal(net.calls.length, 0);
  } finally { net.restore(); }
});

Deno.test("provider-keys save: a key the provider rejects is not stored", async () => {
  signIn(USER);
  const log = useFakeDb(role("editor"));
  const net = stubFetch(() => jsonResponse({}, 401));
  try {
    const r = await call(handler, post({ action: "save", company_id: COMPANY, provider: "openai", api_key: KEY }));
    assert.equal(r.status, 400);
    assert.equal(r.body.error, "OpenAI rejected this key.");
    assert.equal(log.some((q) => q.table === "provider_keys"), false);
  } finally { net.restore(); }
});

Deno.test("provider-keys save: a provider that cannot be reached is a 502 and nothing is stored", async () => {
  signIn(USER);
  const log = useFakeDb(role("editor"));
  const net = stubFetch(() => { throw new Error("offline"); });
  try {
    const r = await call(handler, post({ action: "save", company_id: COMPANY, provider: "gemini", api_key: KEY }));
    assert.equal(r.status, 502);
    assert.equal(log.some((q) => q.table === "provider_keys"), false);
  } finally { net.restore(); }
});

Deno.test("provider-keys save: stores the key encrypted, shows only the last four characters, and never returns the key", async () => {
  signIn(USER);
  const log = useFakeDb((q) => {
    if (q.table === "memberships") return { data: { role: "editor" } };
    if (q.table === "provider_keys" && asked(q, "eq", "is_active", true)) return { data: null }; // no active provider yet
    if (q.table === "provider_keys" && asked(q, "upsert")) return { data: { id: "key-1", is_active: true } };
  });
  const net = stubFetch(() => jsonResponse({ data: [] }));
  try {
    const r = await call(handler, post({ action: "save", company_id: COMPANY, provider: "openai", api_key: ` ${KEY} ` }));
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { ok: true, is_active: true });
    assert.ok(!JSON.stringify(r.body).includes(KEY));

    const row = arg(log.find((q) => q.table === "provider_keys" && asked(q, "upsert"))!, "upsert")![0] as Record<string, unknown>;
    assert.equal(row.key_hint, `…${KEY.slice(-4)}`);
    assert.equal(row.is_active, true);
    assert.equal(row.created_by, USER.id);
    assert.ok(!JSON.stringify(row).includes(KEY));

    const secret = arg(log.find((q) => q.table === "provider_key_secrets")!, "upsert")![0] as { key_id: string; ciphertext: string; iv: string; key_version: number };
    assert.equal(secret.key_id, "key-1");
    assert.ok(!JSON.stringify(secret).includes(KEY));
    assert.equal(await decrypt(secret.ciphertext, secret.iv, secret.key_version), KEY); // trimmed, and readable only through crypto
    assert.equal(net.calls[0].url, "https://api.openai.com/v1/models");
  } finally { net.restore(); }
});

Deno.test("provider-keys save: replacing the key of another provider does not take over the active place", async () => {
  signIn(USER);
  const log = useFakeDb((q) => {
    if (q.table === "memberships") return { data: { role: "editor" } };
    if (q.table === "provider_keys" && asked(q, "eq", "is_active", true)) return { data: { id: "k0", provider: "anthropic" } };
    if (q.table === "provider_keys" && asked(q, "upsert")) return { data: { id: "key-2", is_active: false } };
  });
  const net = stubFetch(() => jsonResponse({ data: [] }));
  try {
    const r = await call(handler, post({ action: "save", company_id: COMPANY, provider: "openai", api_key: KEY }));
    assert.equal(r.body.is_active, false);
    const row = arg(log.find((q) => asked(q, "upsert") && q.table === "provider_keys")!, "upsert")![0] as Record<string, unknown>;
    assert.equal(row.is_active, false);
  } finally { net.restore(); }
});

Deno.test("provider-keys save: re-saving the active provider keeps it active", async () => {
  signIn(USER);
  const log = useFakeDb((q) => {
    if (q.table === "memberships") return { data: { role: "editor" } };
    if (q.table === "provider_keys" && asked(q, "eq", "is_active", true)) return { data: { id: "k0", provider: "openai" } };
    if (q.table === "provider_keys" && asked(q, "upsert")) return { data: { id: "k0", is_active: true } };
  });
  const net = stubFetch(() => jsonResponse({ data: [] }));
  try {
    await call(handler, post({ action: "save", company_id: COMPANY, provider: "openai", api_key: KEY }));
    const row = arg(log.find((q) => asked(q, "upsert") && q.table === "provider_keys")!, "upsert")![0] as Record<string, unknown>;
    assert.equal(row.is_active, true);
  } finally { net.restore(); }
});

Deno.test("provider-keys save: a database error is an unexpected fault, with a reference and no database text", async () => {
  signIn(USER);
  useFakeDb((q) => {
    if (q.table === "memberships") return { data: { role: "editor" } };
    if (q.table === "provider_keys" && asked(q, "upsert")) return { error: { message: "relation secret_table_x broke" } };
  });
  const net = stubFetch(() => jsonResponse({ data: [] }));
  try {
    const r = await call(handler, post({ action: "save", company_id: COMPANY, provider: "openai", api_key: KEY }));
    assert.equal(r.status, 500);
    assert.equal(r.body.code, "server_error");
    assert.ok(r.body.ref);
    assert.ok(!JSON.stringify(r.body).includes("secret_table_x"));
  } finally { net.restore(); }
});

Deno.test("provider-keys save: a local model needs an address, and needs no key", async () => {
  signIn(USER);
  useFakeDb(role("editor"));
  const r = await call(handler, post({ action: "save", company_id: COMPANY, provider: "local" }));
  assert.equal(r.status, 400);
  assert.match(String(r.body.error), /address of your local model/);
});

Deno.test("provider-keys activate: needs a saved key, then clears the active one before setting the new one", async () => {
  signIn(USER);
  useFakeDb((q) => (q.table === "memberships" ? { data: { role: "editor" } } : { data: null }));
  const none = await call(handler, post({ action: "activate", company_id: COMPANY, provider: "gemini" }));
  assert.match(String(none.body.error), /Add a key for this provider first/);

  const log = useFakeDb((q) => {
    if (q.table === "memberships") return { data: { role: "editor" } };
    if (q.table === "provider_keys" && q.single) return { data: { id: "k9" } };
  });
  const ok = await call(handler, post({ action: "activate", company_id: COMPANY, provider: "gemini" }));
  assert.deepEqual(ok.body, { ok: true });
  const updates = log.filter((q) => q.table === "provider_keys" && asked(q, "update"));
  assert.deepEqual(arg(updates[0], "update"), [{ is_active: false }]);
  assert.deepEqual(arg(updates[1], "update"), [{ is_active: true }]);
  assert.ok(asked(updates[1], "eq", "id", "k9"));
});

Deno.test("provider-keys activate: if clearing the active key fails, the new one is not switched on", async () => {
  signIn(USER);
  const log = useFakeDb((q) => {
    if (q.table === "memberships") return { data: { role: "editor" } };
    if (q.single) return { data: { id: "k9" } };
    if (asked(q, "update", { is_active: false })) return { error: { message: "boom" } };
  });
  const r = await call(handler, post({ action: "activate", company_id: COMPANY, provider: "gemini" }));
  assert.equal(r.status, 500);
  assert.equal(log.filter((q) => asked(q, "update", { is_active: true })).length, 0);
});

Deno.test("provider-keys remove: deletes this company's key for the provider only", async () => {
  signIn(USER);
  const log = useFakeDb(role("editor"));
  const r = await call(handler, post({ action: "remove", company_id: COMPANY, provider: "openai" }));
  assert.deepEqual(r.body, { ok: true });
  const del = log.find((q) => asked(q, "delete"))!;
  assert.equal(del.table, "provider_keys");
  assert.ok(asked(del, "eq", "company_id", COMPANY) && asked(del, "eq", "provider", "openai"));
});

Deno.test("provider-keys models: needs a saved key", async () => {
  signIn(USER);
  useFakeDb(role("editor"));
  const r = await call(handler, post({ action: "models", company_id: COMPANY, provider: "openai" }));
  assert.match(String(r.body.error), /Add a key for this provider first/);
});

Deno.test("provider-keys models: decrypts the saved key to ask the provider, and lists chat models, newest first", async () => {
  const { encrypt } = await import("../_shared/crypto.ts");
  const stored = await encrypt(KEY);
  signIn(USER);
  useFakeDb((q) => {
    if (q.table === "memberships") return { data: { role: "editor" } };
    if (q.table === "provider_keys") return { data: { base_url: null, provider_key_secrets: [stored] } };
  });
  const net = stubFetch(() => jsonResponse({ data: [{ id: "gpt-4o" }, { id: "gpt-5" }, { id: "text-embedding-3" }, { id: "whisper-1" }, { id: "gpt-4o-audio-preview" }] }));
  try {
    const r = await call(handler, post({ action: "models", company_id: COMPANY, provider: "openai" }));
    assert.deepEqual(r.body.models, ["gpt-5", "gpt-4o"]);
    assert.equal((net.calls[0].init?.headers as Record<string, string>).Authorization, `Bearer ${KEY}`);
  } finally { net.restore(); }
});

Deno.test("provider-keys models: a provider fault is a 502 with a plain message", async () => {
  const { encrypt } = await import("../_shared/crypto.ts");
  const stored = await encrypt(KEY);
  signIn(USER);
  useFakeDb((q) => {
    if (q.table === "memberships") return { data: { role: "editor" } };
    if (q.table === "provider_keys") return { data: { base_url: null, provider_key_secrets: stored } };
  });
  const net = stubFetch(() => { throw new Error("socket closed"); });
  try {
    const r = await call(handler, post({ action: "models", company_id: COMPANY, provider: "openai" }));
    assert.equal(r.status, 502);
    assert.match(String(r.body.error), /Couldn't get the model list/);
    assert.ok(!JSON.stringify(r.body).includes("socket"));
  } finally { net.restore(); }
});
