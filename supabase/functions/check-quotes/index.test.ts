// Run with: deno test --allow-env --allow-net=127.0.0.1 supabase/functions/check-quotes/
// Numbers in brackets are the acceptance criteria of docs/specs/mcp-planning.md.
import assert from "node:assert/strict";
import { call, COMPANY, loadHandler, PIECE, post, signIn, stubPublicNet, useFakeDb, USER } from "../_shared/test-harness.ts";

const handler = await loadHandler(new URL("./index.ts", import.meta.url).href);
const ID = (n: number) => `55555555-5555-4555-8555-${String(n).padStart(12, "0")}`;
const REAL = "Acme cut stock-outs by 18%";
const html = (body: string, status = 200) => new Response(body, { status, headers: { "Content-Type": "text/html" } });
const PAGE = `<html><body><article>${"Some other words here. ".repeat(12)}</article><aside><p>Acme cut <b>stock-outs</b> by 18%, they said.</p></aside></body></html>`;
const row = (n: number, more: Record<string, unknown> = {}) =>
  ({ id: ID(n), quote: REAL, source_type: "web", quote_status: "unverified", quote_check: null, sources: { url: "https://example.com/a" }, ...more });

/** Runs one call with these items in the database. Returns the results by item number, what was stored, and the requests made. */
async function check(rows: ReturnType<typeof row>[], route: (url: string) => Response | Promise<Response>, opts: { stage?: string; member?: boolean; seconds?: number; ids?: string[]; private?: string[] } = {}) {
  signIn(USER);
  const log = useFakeDb((q) => {
    if (q.table === "pieces") return { data: { id: PIECE, company_id: COMPANY, stage: opts.stage ?? "research" } };
    if (q.table === "memberships") return { data: opts.member === false ? null : { role: "member" } };
    if (q.table === "research_items") return { data: rows };
  }, () => ({ data: 1 }));
  const net = stubPublicNet(route, { private: opts.private });
  try {
    const r = await call(handler, post({ piece_id: PIECE, items: opts.ids ?? rows.map((x) => x.id), ...(opts.seconds === undefined ? {} : { seconds: opts.seconds }) }));
    const stored = log.filter((q) => q.table === "rpc:save_quote_checks").flatMap((q) => (q.calls[0].args[0] as { results: { item: string; result: string }[] }).results);
    return { ...r, results: (r.body.results ?? []) as { item: string; result: string; reason?: string }[], stored, calls: net.calls.map((c) => c.url) };
  } finally { net.restore(); }
}

Deno.test("check-quotes: only a signed-in member (2)", async () => {
  signIn(USER);
  assert.equal((await call(handler, post({ piece_id: PIECE, items: [ID(1)] }, { token: null }))).status, 401);
  const out = await check([row(1)], () => html(PAGE), { member: false });
  assert.equal(out.status, 403);
  assert.equal(out.calls.length, 0);
  assert.equal((await check([], () => html(PAGE))).status, 400);
});

Deno.test("check-quotes: a signed-off piece is checked, and nothing is stored (mcp-finished-pieces 12)", async () => {
  const r = await check([row(1, { quote_status: "verified", quote_check: "found" }), row(2, { quote: "Acme doubled its revenue" })], () => html(PAGE), { stage: "done" });
  assert.deepEqual(r.results.map((x) => x.result), ["found", "not_found"]);
  assert.equal(r.body.saved, false);
  assert.equal(r.stored.length, 0);
  assert.equal((await check([row(1)], () => html(PAGE), { stage: "done", member: false })).status, 403);
});

Deno.test("check-quotes: a real quote is found, also outside the article, and an invented one is not (1, 4)", async () => {
  const r = await check([row(1), row(2, { quote: "Acme doubled its revenue" })], () => html(PAGE));
  assert.deepEqual(r.results.map((x) => x.result), ["found", "not_found"]);
  assert.equal(r.calls.length, 1); // (6) one page, read once
  assert.deepEqual(r.stored.map((x) => x.result), ["found", "not_found"]);
});

Deno.test("check-quotes: a page that cannot be read does not stop the others (6)", async () => {
  const at = (url: string) => ({ sources: { url } });
  const r = await check([row(1, at("https://blocked.example/")), row(2), row(3, at("https://www.linkedin.com/posts/x")), row(4, at("https://intranet.example/"))],
    (url) => (url.includes("blocked") ? html("no", 403) : html(PAGE)), { private: ["intranet.example"] });
  assert.deepEqual(r.results.map((x) => x.result), ["page_unread", "found", "page_unread", "page_unread"]);
  assert.equal(r.results[0].reason, "The site answered 403.");
  assert.match(String(r.results[2].reason), /blocks automated fetching\.$/);
  assert.ok(!r.calls.some((u) => u.includes("linkedin") || u.includes("intranet")));
});

Deno.test("check-quotes: follows a redirect on the same site only (5)", async () => {
  const to = (location: string) => new Response(null, { status: 301, headers: { Location: location } });
  const from = row(1, { sources: { url: "http://example.com/a" } });
  const same = await check([from], (url) => (url === "https://www.example.com/b" ? html(PAGE) : to("https://www.example.com/b")));
  assert.equal(same.results[0].result, "found");
  const other = await check([from], (url) => (url.includes("other") ? html(PAGE) : to("https://other.example/")));
  assert.deepEqual([other.results[0].result, other.results[0].reason, other.calls.length], ["page_unread", "The address leads to another site.", 1]);
  const down = await check([row(1)], () => to("http://example.com/a"));
  assert.equal(down.results[0].reason, "The address leads to another site.");
  const loop = await check([from], () => to("/again"));
  assert.deepEqual([loop.results[0].reason, loop.calls.length], ["The address redirects too many times.", 4]);
});

Deno.test("check-quotes: what is checked in another way, has no quote or is not there is not touched (9, 11)", async () => {
  const r = await check([row(1, { quote_status: "cited" }), row(2, { quote_status: "verified" }), row(3, { source_type: "card" }), row(4, { quote: " " }), row(5, { sources: null }),
    row(6, { quote_status: "verified", quote_check: "found" })], () => html(PAGE), { ids: [1, 2, 3, 4, 5, 6, 7].map(ID) });
  assert.deepEqual(r.results.map((x) => x.result), ["other_way", "other_way", "other_way", "no_quote", "other_way", "found", "unknown"]);
  assert.deepEqual(r.stored.map((x) => x.item), [ID(6)]);
});

Deno.test("check-quotes: at most five pages, and what is not reached in time gets no result (7)", async () => {
  const many = await check([1, 2, 3, 4, 5, 6].map((n) => row(n, { sources: { url: `https://example.com/${n}` } })), () => html(PAGE));
  assert.deepEqual([many.calls.length, many.results[5].result, many.stored.length], [5, "not_checked", 5]);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = await check([row(1), row(2, { sources: { url: "https://slow.example/" } })],
    (url) => (url.includes("slow") ? new Promise<Response>((ok) => { timer = setTimeout(() => ok(html(PAGE)), 5000); }) : html(PAGE)), { seconds: 0.3 });
  clearTimeout(timer);
  assert.equal(slow.results[0].result, "found");
  assert.equal(slow.results[1].result, "not_checked");
  assert.ok(!slow.stored.some((x) => x.item === ID(2)));
});
