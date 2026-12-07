// Run with: deno test --allow-env --allow-net=127.0.0.1 supabase/functions/fetch-url/
import assert from "node:assert/strict";
import { call, COMPANY, loadHandler, post, signIn, stubPublicNet, useFakeDb, USER } from "../_shared/test-harness.ts";

const handler = await loadHandler(new URL("./index.ts", import.meta.url).href);
const member = (q: { table: string }) => (q.table === "memberships" ? { data: { role: "member" } } : undefined);

Deno.test("fetch-url: refuses a call that is not signed in", async () => {
  signIn(USER);
  const r = await call(handler, post({ company_id: COMPANY, url: "https://example.com" }, { token: null }));
  assert.equal(r.status, 401);
  assert.equal(r.body.error, "Sign in first.");
});

Deno.test("fetch-url: refuses a token the server does not know", async () => {
  signIn(USER);
  const r = await call(handler, post({}, { token: "stale" }));
  assert.equal(r.status, 401);
  assert.match(String(r.body.error), /session has expired/);
});

Deno.test("fetch-url: refuses anything but POST, and answers a browser preflight", async () => {
  const get = await handler(post({}, { method: "GET" }));
  assert.equal(get.status, 405);
  const pre = await handler(new Request("http://localhost/fn", { method: "OPTIONS", headers: { Origin: "http://localhost:5173" } }));
  assert.equal(pre.status, 200);
  assert.equal(pre.headers.get("Access-Control-Allow-Origin"), "http://localhost:5173");
  const other = await handler(new Request("http://localhost/fn", { method: "OPTIONS", headers: { Origin: "https://evil.example" } }));
  assert.equal(other.headers.get("Access-Control-Allow-Origin"), null);
});

Deno.test("fetch-url: refuses a person who is not in the company", async () => {
  signIn(USER);
  useFakeDb(() => ({ data: null }));
  const r = await call(handler, post({ company_id: COMPANY, url: "https://example.com" }));
  assert.equal(r.status, 403);
});

Deno.test("fetch-url: refuses a missing or malformed company id", async () => {
  signIn(USER);
  useFakeDb(member);
  assert.equal((await call(handler, post({ url: "https://example.com" }))).status, 400);
  const bad = await call(handler, post({ company_id: "nope", url: "https://example.com" }));
  assert.equal(bad.status, 400);
  assert.equal(bad.body.field, "company_id");
});

Deno.test("fetch-url: a paste-only site is answered as 'paste instead', with no request made", async () => {
  signIn(USER);
  useFakeDb(member);
  const r = await call(handler, post({ company_id: COMPANY, url: "https://www.linkedin.com/posts/x" }));
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, false);
  assert.equal(r.body.paste, true);
});

Deno.test("fetch-url: a bad address is a 400 the writer can read", async () => {
  signIn(USER);
  useFakeDb(member);
  const r = await call(handler, post({ company_id: COMPANY, url: "not a url" }));
  assert.equal(r.status, 400);
  assert.match(String(r.body.error), /full web address/);
});

Deno.test("fetch-url: a request body that is not JSON, or too long a field, is a 400 that names no value", async () => {
  signIn(USER);
  useFakeDb(member);
  const notJson = await handler(new Request("http://localhost/fn", { method: "POST", headers: { Authorization: "Bearer good-token" }, body: "{oops" }));
  assert.equal(notJson.status, 400);
  const long = await call(handler, post({ company_id: COMPANY, url: "https://a.test/" + "x".repeat(2100) }));
  assert.equal(long.status, 400);
  assert.equal(long.body.field, "url");
  assert.ok(!JSON.stringify(long.body).includes("xxxx"));
});

const PAGE = `<html><head><title>Case study</title></head><body><article><h1>Acme</h1><p>${"Acme cut stock-outs by 18% after weekly planning. ".repeat(8)}</p></article></body></html>`;
const html = (body: string, status = 200, type = "text/html") => new Response(body, { status, headers: { "Content-Type": type } });

Deno.test("fetch-url: returns the readable text of a public page", async () => {
  signIn(USER);
  useFakeDb(member);
  const net = stubPublicNet(() => html(PAGE));
  try {
    const r = await call(handler, post({ company_id: COMPANY, url: "https://example.com/case" }));
    assert.equal(r.body.ok, true);
    assert.equal(r.body.title, "Case study");
    assert.match(String(r.body.text), /^# Acme/);
    assert.equal(r.body.url, "https://example.com/case");
    assert.equal(net.calls.length, 1);
  } finally { net.restore(); }
});

Deno.test("fetch-url: a private address is refused before any request", async () => {
  signIn(USER);
  useFakeDb(member);
  const net = stubPublicNet(() => html(PAGE), { private: ["intranet.example.com"] });
  try {
    const r = await call(handler, post({ company_id: COMPANY, url: "https://intranet.example.com/" }));
    assert.equal(r.status, 400);
    assert.match(String(r.body.error), /public web address/);
    assert.equal(net.calls.length, 0);
  } finally { net.restore(); }
});

Deno.test("fetch-url: site problems come back as 'paste instead', not as an error", async () => {
  signIn(USER);
  useFakeDb(member);
  const cases: [Response | (() => never), RegExp][] = [
    [html("nope", 403), /answered 403/],
    [html("{}", 200, "application/json"), /isn't a web page/],
    [html("<p>tiny</p>"), /Couldn't find readable text/],
  ];
  for (const [res, reason] of cases) {
    const net = stubPublicNet(() => (res as Response).clone());
    try {
      const r = await call(handler, post({ company_id: COMPANY, url: "https://example.com/x" }));
      assert.equal(r.status, 200);
      assert.equal(r.body.ok, false);
      assert.equal(r.body.paste, true);
      assert.match(String(r.body.reason), reason);
    } finally { net.restore(); }
  }
  const net = stubPublicNet(() => { throw new Error("timeout"); });
  try {
    const r = await call(handler, post({ company_id: COMPANY, url: "https://example.com/x" }));
    assert.match(String(r.body.reason), /didn't respond/);
  } finally { net.restore(); }
});

Deno.test("fetch-url: a redirect is returned with the new address, not followed", async () => {
  signIn(USER);
  useFakeDb(member);
  const net = stubPublicNet(() => new Response(null, { status: 301, headers: { Location: "/final" } }));
  try {
    const r = await call(handler, post({ company_id: COMPANY, url: "https://example.com/old" }));
    assert.equal(r.body.ok, false);
    assert.equal(r.body.redirect, "https://example.com/final");
    assert.equal(net.calls.length, 1);
  } finally { net.restore(); }
});
