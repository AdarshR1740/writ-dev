// Run with: deno test --allow-env --allow-net=127.0.0.1 --allow-read=supabase/functions supabase/functions/publish/
import assert from "node:assert/strict";
import { arg, asked, call, COMPANY, jsonResponse, loadHandler, PIECE, post, type Query, type Reply, signIn, stubPublicNet, useFakeDb, USER } from "../_shared/test-harness.ts";
import { decrypt, encrypt } from "../_shared/crypto.ts";

const handler = await loadHandler(new URL("./index.ts", import.meta.url).href);
const APP_PASSWORD = "abcd efgh ijkl mnop qrst uvwx";
const role = (r: string) => (q: Query): Reply | void => (q.table === "memberships" ? { data: { role: r } } : undefined);
const save = (extra: Record<string, unknown> = {}) =>
  post({ action: "save_target", company_id: COMPANY, site_url: "blog.example.com", username: "ed", app_password: APP_PASSWORD, ...extra });

Deno.test("publish: an unknown action is refused", async () => {
  signIn(USER);
  useFakeDb(role("editor"));
  assert.match(String((await call(handler, post({ company_id: COMPANY }))).body.error), /Unknown action/);
});

Deno.test("publish save_target: only editors", async () => {
  signIn(USER);
  useFakeDb(role("member"));
  const r = await call(handler, save());
  assert.equal(r.status, 403);
});

Deno.test("publish save_target: refuses a site that is not https, or not an address", async () => {
  signIn(USER);
  useFakeDb(role("editor"));
  assert.match(String((await call(handler, save({ site_url: "http://blog.example.com" }))).body.error), /https/);
  assert.match(String((await call(handler, save({ site_url: "https://" }))).body.error), /isn't a web address/);
});

Deno.test("publish save_target: refuses a missing username or a short application password", async () => {
  signIn(USER);
  useFakeDb(role("editor"));
  assert.match(String((await call(handler, save({ username: " " }))).body.error), /application password/);
  assert.match(String((await call(handler, save({ app_password: "short pass" }))).body.error), /application password/);
});

Deno.test("publish save_target: a private address is refused before any request", async () => {
  signIn(USER);
  useFakeDb(role("editor"));
  const net = stubPublicNet(() => jsonResponse({}), { private: ["blog.example.com"] });
  try {
    const r = await call(handler, save());
    assert.equal(r.status, 400);
    assert.match(String(r.body.error), /public web address/);
    assert.equal(net.calls.length, 0);
  } finally { net.restore(); }
});

Deno.test("publish save_target: a site that rejects the login, has no REST API or is down gets its own message", async () => {
  signIn(USER);
  useFakeDb(role("editor"));
  const cases: [number, RegExp][] = [[401, /rejected that username/], [403, /rejected that username/], [404, /No WordPress REST API/], [500, /answered 500/]];
  for (const [status, text] of cases) {
    const net = stubPublicNet(() => jsonResponse({}, status));
    try {
      const r = await call(handler, save());
      assert.match(String(r.body.error), text, String(status));
    } finally { net.restore(); }
  }
});

Deno.test("publish save_target: a redirect, or a site that cannot be reached, is reported", async () => {
  signIn(USER);
  useFakeDb(role("editor"));
  let net = stubPublicNet(() => new Response(null, { status: 301, headers: { Location: "https://www.blog.example.com" } }));
  try { assert.match(String((await call(handler, save())).body.error), /redirected/); } finally { net.restore(); }
  net = stubPublicNet(() => { throw new Error("down"); });
  try {
    const r = await call(handler, save());
    assert.equal(r.status, 502);
    assert.match(String(r.body.error), /Couldn't reach the site/);
  } finally { net.restore(); }
});

Deno.test("publish save_target: a user who cannot create posts is refused", async () => {
  signIn(USER);
  useFakeDb(role("editor"));
  const net = stubPublicNet(() => jsonResponse({ capabilities: { read: true } }));
  try { assert.match(String((await call(handler, save())).body.error), /can't create posts/); } finally { net.restore(); }
});

Deno.test("publish save_target: checks the login against the site, then stores the password encrypted", async () => {
  signIn(USER);
  const log = useFakeDb((q) => {
    if (q.table === "memberships") return { data: { role: "editor" } };
    if (q.table === "publishing_targets") return { data: { id: "t1" } };
  });
  const net = stubPublicNet(() => jsonResponse({ capabilities: { edit_posts: true } }));
  try {
    const r = await call(handler, save({ site_url: "https://blog.example.com/wp-admin/options.php/" }));
    assert.deepEqual(r.body, { ok: true, site_url: "https://blog.example.com" });
    assert.equal(net.calls[0].url, "https://blog.example.com/wp-json/wp/v2/users/me?context=edit");
    // Spaces in an application password are dropped when it is sent.
    assert.equal((net.calls[0].init?.headers as Record<string, string>).Authorization, "Basic " + btoa(`ed:${APP_PASSWORD.replace(/ /g, "")}`));

    const target = arg(log.find((q) => q.table === "publishing_targets")!, "upsert")![0] as Record<string, unknown>;
    assert.equal(target.key_hint, "…uvwx");
    assert.ok(!JSON.stringify(target).includes("abcd"));
    const secret = arg(log.find((q) => q.table === "publishing_target_secrets")!, "upsert")![0] as { ciphertext: string; iv: string; key_version: number; target_id: string };
    assert.equal(secret.target_id, "t1");
    assert.ok(!JSON.stringify(secret).includes("abcd"));
    assert.equal(await decrypt(secret.ciphertext, secret.iv, secret.key_version), APP_PASSWORD);
    assert.ok(!JSON.stringify(r.body).includes("abcd"));
  } finally { net.restore(); }
});

Deno.test("publish save_target: a site in a subfolder keeps its folder", async () => {
  signIn(USER);
  useFakeDb((q) => (q.table === "memberships" ? { data: { role: "editor" } } : { data: { id: "t1" } }));
  const net = stubPublicNet(() => jsonResponse({ capabilities: { edit_posts: true } }));
  try {
    const r = await call(handler, save({ site_url: "https://example.com/blog/" }));
    assert.equal(r.body.site_url, "https://example.com/blog");
  } finally { net.restore(); }
});

Deno.test("publish remove_target: only editors, and only this company's WordPress connection", async () => {
  signIn(USER);
  useFakeDb(role("member"));
  assert.equal((await call(handler, post({ action: "remove_target", company_id: COMPANY }))).status, 403);
  const log = useFakeDb(role("editor"));
  const r = await call(handler, post({ action: "remove_target", company_id: COMPANY }));
  assert.deepEqual(r.body, { ok: true });
  const del = log.find((q) => asked(q, "delete"))!;
  assert.ok(asked(del, "eq", "company_id", COMPANY) && asked(del, "eq", "kind", "wordpress"));
});

// --- wordpress_draft ---

const piece = (over: Record<string, unknown> = {}) => ({ id: PIECE, company_id: COMPANY, title: "Original title", stage: "done", code: "SI-1", version: 1, ...over });
async function targetRow(over: Record<string, unknown> = {}) {
  return { id: "t1", site_url: "https://blog.example.com", username: "ed", publishing_target_secrets: [await encrypt(APP_PASSWORD)], ...over };
}
const draftDb = (p: unknown, t: unknown, memberRole = "member") =>
  useFakeDb((q) => {
    if (q.table === "memberships") return { data: { role: memberRole } };
    if (q.table === "pieces") return { data: p };
    if (q.table === "publishing_targets") return { data: t };
  });
const draft = (extra: Record<string, unknown> = {}) => post({ action: "wordpress_draft", piece_id: PIECE, html: "<p>Hello</p>", ...extra });

Deno.test("publish wordpress_draft: an unknown piece is a 404, and someone outside the company is refused", async () => {
  signIn(USER);
  draftDb(null, null);
  assert.equal((await call(handler, draft())).status, 404);
  useFakeDb((q) => (q.table === "pieces" ? { data: piece() } : { data: null }));
  assert.equal((await call(handler, draft())).status, 403);
});

Deno.test("publish wordpress_draft: only a signed-off piece with text, and a connected site", async () => {
  signIn(USER);
  draftDb(piece({ stage: "writing" }), null);
  assert.match(String((await call(handler, draft())).body.error), /sign off the piece/);
  draftDb(piece(), null);
  assert.match(String((await call(handler, draft({ html: "  " }))).body.error), /no text to send/);
  assert.match(String((await call(handler, draft())).body.error), /Connect a WordPress site/);
  draftDb(piece(), await targetRow({ publishing_target_secrets: [] }));
  assert.match(String((await call(handler, draft())).body.error), /connection is incomplete/);
});

Deno.test("publish wordpress_draft: sends a draft post with the saved login, and records the export", async () => {
  signIn(USER);
  const log = draftDb(piece(), await targetRow());
  const net = stubPublicNet(() => jsonResponse({ id: 77, link: "https://blog.example.com/?p=77" }, 201));
  try {
    const r = await call(handler, draft({ title: "A".repeat(400), excerpt: "e".repeat(600) }));
    assert.deepEqual(r.body, { post_id: 77, edit_url: "https://blog.example.com/wp-admin/post.php?post=77&action=edit" });
    const sent = net.calls[0];
    assert.equal(sent.url, "https://blog.example.com/wp-json/wp/v2/posts");
    assert.equal(sent.init?.method, "POST");
    assert.equal((sent.init?.headers as Record<string, string>).Authorization, "Basic " + btoa(`ed:${APP_PASSWORD.replace(/ /g, "")}`));
    const payload = JSON.parse(String(sent.init?.body));
    assert.equal(payload.status, "draft"); // never published straight away
    assert.equal(payload.title.length, 300);
    assert.equal(payload.excerpt.length, 500);
    assert.equal(payload.content, "<p>Hello</p>");

    const event = arg(log.find((q) => q.table === "piece_events")!, "upsert")![0] as Record<string, unknown>;
    assert.equal(event.action, "exported");
    assert.equal(event.piece_id, PIECE);
    assert.equal(event.actor, USER.id);
  } finally { net.restore(); }
});

Deno.test("publish wordpress_draft: uses the piece's own title when none is sent", async () => {
  signIn(USER);
  draftDb(piece(), await targetRow());
  const net = stubPublicNet(() => jsonResponse({ id: 5 }));
  try {
    await call(handler, draft());
    assert.equal(JSON.parse(String(net.calls[0].init?.body)).title, "Original title");
  } finally { net.restore(); }
});

Deno.test("publish wordpress_draft: WordPress refusals and faults are reported in plain words", async () => {
  signIn(USER);
  draftDb(piece(), await targetRow());
  const cases: [Response, number, RegExp][] = [
    [jsonResponse({}, 401), 400, /saved credentials/],
    [jsonResponse({}, 500), 502, /answered 500/],
    [jsonResponse({}), 502, /didn't return the new post/],
  ];
  for (const [res, status, text] of cases) {
    const net = stubPublicNet(() => res.clone());
    try {
      const r = await call(handler, draft());
      assert.equal(r.status, status);
      assert.match(String(r.body.error), text);
    } finally { net.restore(); }
  }
});

Deno.test("publish wordpress_draft: a lost history entry does not turn a sent draft into an error", async () => {
  signIn(USER);
  // The fake answers must be plain values, so the target is built first.
  const target = await targetRow();
  useFakeDb((q) => {
    if (q.table === "memberships") return { data: { role: "member" } };
    if (q.table === "pieces") return { data: piece() };
    if (q.table === "publishing_targets") return { data: target };
    if (q.table === "piece_events") return { error: { message: "insert failed" } };
  });
  const net = stubPublicNet(() => jsonResponse({ id: 9 }));
  try {
    const r = await call(handler, draft());
    assert.equal(r.status, 200);
    assert.equal(r.body.post_id, 9);
    assert.ok(Array.isArray(r.body.warnings) && r.body.warnings.length > 0);
  } finally { net.restore(); }
});

Deno.test("publish wordpress_draft: an AI app's own id goes in the history entry, and the web app has none", async () => {
  const claims = btoa(JSON.stringify({ sub: USER.id, client_id: "0a000000-0000-4000-8000-000000000001" })).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  const token = `h.${claims}.s`;
  const body = { action: "wordpress_draft", piece_id: PIECE, html: "<p>Hello</p>" };
  for (const [t, id] of [[token, "0a000000-0000-4000-8000-000000000001"], ["good-token", undefined]] as const) {
    signIn(USER, t);
    const log = draftDb(piece(), await targetRow());
    const net = stubPublicNet(() => jsonResponse({ id: 5 }));
    try {
      assert.equal((await call(handler, post(body, { token: t }))).status, 200);
      const event = arg(log.find((q) => q.table === "piece_events")!, "upsert")![0] as { detail: Record<string, unknown> };
      assert.equal(event.detail.client_id, id);
    } finally { net.restore(); }
  }
});

Deno.test("publish wordpress_draft: nothing goes to another site than the one that was agreed to", async () => {
  signIn(USER);
  draftDb(piece(), await targetRow());
  const net = stubPublicNet(() => jsonResponse({ id: 5 }));
  try {
    assert.match(String((await call(handler, draft({ site_url: "https://old.example.com" }))).body.error), /connected site is now https:\/\/blog\.example\.com\. Nothing was sent/);
    assert.equal(net.calls.length, 0);
    assert.equal((await call(handler, draft({ site_url: "https://blog.example.com" }))).status, 200);
  } finally { net.restore(); }
});

Deno.test("publish wordpress_draft: no answer from the site does not say that nothing was sent", async () => {
  signIn(USER);
  draftDb(piece(), await targetRow());
  const net = stubPublicNet(() => { throw new Error("timed out"); });
  try {
    const r = await call(handler, draft());
    assert.equal(r.status, 502);
    assert.match(String(r.body.error), /may be there already\. Look in WordPress/);
  } finally { net.restore(); }
});
