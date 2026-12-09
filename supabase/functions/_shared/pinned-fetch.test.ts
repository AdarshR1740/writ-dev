// Run with: deno test --allow-env --allow-net=127.0.0.1,192.0.2.1 supabase/functions/_shared/
import assert from "node:assert/strict";
import { ConnectError, pinnedRequest, pinningOffAllowed, readResponse, resolvePublic, safeFetch } from "./pinned-fetch.ts";
import { UserError } from "./cors.ts";

const enc = new TextEncoder();

/** A byte stream that delivers `parts` one at a time, so reads span chunk boundaries. */
function stream(...parts: string[]): ReadableStream<Uint8Array> {
  let i = 0;
  return new ReadableStream({
    pull(c) {
      if (i < parts.length) c.enqueue(enc.encode(parts[i++]));
      else c.close();
    },
  });
}

const text = async (r: Response) => await r.text();

Deno.test("readResponse: content-length body, split across chunks", async () => {
  const r = await readResponse(stream("HTTP/1.1 200 OK\r\nContent-Le", "ngth: 5\r\nX-A: b\r\n\r\nhe", "llo"), "GET", 1000);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("x-a"), "b");
  assert.equal(await text(r), "hello");
});

Deno.test("readResponse: chunked body", async () => {
  const r = await readResponse(
    stream("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n", "6;ext=1\r\n world\r\n0\r\n\r\n"),
    "GET",
    1000,
  );
  assert.equal(await text(r), "hello world");
});

Deno.test("readResponse: body until the connection closes, and bare LF line endings", async () => {
  const r = await readResponse(stream("HTTP/1.0 200 OK\nContent-Type: text/plain\n\nabc", "def"), "GET", 1000);
  assert.equal(await text(r), "abcdef");
});

Deno.test("readResponse: no body for 204, 304 and HEAD", async () => {
  for (const [method, line] of [["GET", "204 No Content"], ["GET", "304 Not Modified"], ["HEAD", "200 OK"]]) {
    const r = await readResponse(stream(`HTTP/1.1 ${line}\r\nContent-Length: 10\r\n\r\n`), method, 1000);
    assert.equal(await text(r), "");
  }
});

Deno.test("readResponse: skips a 100 Continue and returns the real answer", async () => {
  const r = await readResponse(stream("HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 201 Created\r\nContent-Length: 2\r\n\r\nok"), "POST", 1000);
  assert.equal(r.status, 201);
  assert.equal(await text(r), "ok");
});

Deno.test("readResponse: a body over the cap is cut at cap + 1 bytes, in every framing", async () => {
  const big = "x".repeat(50);
  const a = await readResponse(stream(`HTTP/1.1 200 OK\r\nContent-Length: 50\r\n\r\n${big}`), "GET", 10);
  assert.equal((await text(a)).length, 11);
  const b = await readResponse(stream(`HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n32\r\n${big}\r\n0\r\n\r\n`), "GET", 10);
  assert.equal((await text(b)).length, 11);
  const c = await readResponse(stream(`HTTP/1.1 200 OK\r\n\r\n${big}`), "GET", 10);
  assert.equal((await text(c)).length, 11);
});

Deno.test("readResponse: refuses what it cannot trust", async () => {
  const bad = [
    "garbage\r\n\r\n",
    "HTTP/1.1 200 OK\r\nContent-Encoding: gzip\r\nContent-Length: 1\r\n\r\nx",
    "HTTP/1.1 200 OK\r\nContent-Length: abc\r\n\r\nx",
    "HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\nshort",
    "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\nzz\r\n",
    "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhel",
    "HTTP/1.1 101 Switching Protocols\r\n\r\n",
    "HTTP/1.1 200 OK\r\nno-colon-header\r\n\r\n",
    "HTTP/1.1 200 OK\r\nX: " + "a".repeat(70_000) + "\r\n\r\n",
    "",
  ];
  for (const raw of bad) {
    await assert.rejects(() => readResponse(stream(raw), "GET", 1000));
  }
});

Deno.test("resolvePublic: refuses IP literals, localhost and dotless names without any lookup", async () => {
  for (const host of ["127.0.0.1", "10.0.0.5", "::1", "localhost", "intranet"]) {
    await assert.rejects(() => resolvePublic(host), UserError);
  }
});

Deno.test("safeFetch: refuses non-http addresses and private literals", async () => {
  await assert.rejects(() => safeFetch("file:///etc/passwd"), UserError);
  await assert.rejects(() => safeFetch("http://127.0.0.1:1/"), UserError);
  await assert.rejects(() => safeFetch("http://169.254.169.254/latest/meta-data"), UserError);
});

Deno.test("pinnedRequest: connects to the given address, sends the real Host header, POSTs a body, and reads the answer", async () => {
  let seen: { method: string; host: string | null; auth: string | null; body: string; enc: string | null } | null = null;
  const server = Deno.serve({ hostname: "127.0.0.1", port: 0, onListen: () => {} }, async (req) => {
    seen = { method: req.method, host: req.headers.get("host"), auth: req.headers.get("authorization"), body: await req.text(), enc: req.headers.get("accept-encoding") };
    return new Response(JSON.stringify({ ok: true }), { status: 201, headers: { "content-type": "application/json" } });
  });
  try {
    const port = server.addr.port;
    const res = await pinnedRequest(new URL(`http://example.test:${port}/v1/models?x=1`), {
      ip: "127.0.0.1",
      method: "POST",
      headers: { Authorization: "Bearer k", "Content-Type": "application/json", Host: "evil.test", "Accept-Encoding": "gzip" },
      body: '{"a":1}',
    });
    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), { ok: true });
    assert.deepEqual(seen, { method: "POST", host: `example.test:${port}`, auth: "Bearer k", body: '{"a":1}', enc: "identity" });
  } finally {
    await server.shutdown();
  }
});

Deno.test("pinnedRequest: refuses header injection", async () => {
  const url = new URL("http://example.test/");
  await assert.rejects(() => pinnedRequest(url, { ip: "127.0.0.1", headers: { "X-A": "a\r\nInjected: 1" } }));
  await assert.rejects(() => pinnedRequest(url, { ip: "127.0.0.1", method: "GET /x HTTP/1.1\r\nX:" }));
});

Deno.test("pinnedRequest: returns a 3xx as is, never follows it", async () => {
  const server = Deno.serve({ hostname: "127.0.0.1", port: 0, onListen: () => {} }, () =>
    new Response(null, { status: 302, headers: { location: "http://127.0.0.1:1/secret" } }));
  try {
    const res = await pinnedRequest(new URL(`http://example.test:${server.addr.port}/`), { ip: "127.0.0.1" });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), "http://127.0.0.1:1/secret");
  } finally {
    await server.shutdown();
  }
});

Deno.test("pinnedRequest: an aborted signal stops a slow server", async () => {
  const server = Deno.serve({ hostname: "127.0.0.1", port: 0, onListen: () => {} }, async () => {
    await new Promise((r) => setTimeout(r, 3000));
    return new Response("late");
  });
  try {
    const t = Date.now();
    await assert.rejects(() => pinnedRequest(new URL(`http://example.test:${server.addr.port}/`), { ip: "127.0.0.1", signal: AbortSignal.timeout(200) }));
    assert.ok(Date.now() - t < 2000, "should stop well before the server answers");
  } finally {
    await server.shutdown();
  }
});

Deno.test("readResponse: many tiny chunks of a large body are read without trouble", async () => {
  const parts = ["HTTP/1.1 200 OK\r\nContent-Length: 200000\r\n\r\n"];
  for (let i = 0; i < 20000; i++) parts.push("0123456789");
  const r = await readResponse(stream(...parts), "GET", 1_000_000);
  assert.equal((await text(r)).length, 200000);
});

Deno.test("readResponse: refuses an endless run of interim responses", async () => {
  const parts: string[] = [];
  for (let i = 0; i < 10; i++) parts.push("HTTP/1.1 100 Continue\r\n\r\n");
  await assert.rejects(() => readResponse(stream(...parts, "HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n"), "GET", 1000));
});

Deno.test("pinnedRequest: a refused connection is a ConnectError, a bad answer after the request is not", async () => {
  await assert.rejects(() => pinnedRequest(new URL("http://example.test:1/"), { ip: "127.0.0.1" }), ConnectError);
  const server = Deno.serve({ hostname: "127.0.0.1", port: 0, onListen: () => {} }, () => new Response("x", { headers: { "content-encoding": "gzip" } }));
  try {
    const err = await pinnedRequest(new URL(`http://example.test:${server.addr.port}/`), { ip: "127.0.0.1" }).catch((e) => e);
    assert.ok(err instanceof Error && !(err instanceof ConnectError));
  } finally {
    await server.shutdown();
  }
});

Deno.test("pinnedRequest: an abort during a slow connect is honoured", async () => {
  // 192.0.2.1 is a documentation address that is not routed: the connect hangs or fails fast, but never succeeds.
  const t = Date.now();
  await assert.rejects(() => pinnedRequest(new URL("http://example.test/"), { ip: "192.0.2.1", signal: AbortSignal.timeout(300) }));
  assert.ok(Date.now() - t < 3000);
});

/** Runs `fn` with these environment values (undefined removes one), then puts the old values back. */
function withEnv(values: Record<string, string | undefined>, fn: () => void) {
  const before = Object.fromEntries(Object.keys(values).map((k) => [k, Deno.env.get(k)]));
  const set = (o: Record<string, string | undefined>) => { for (const [k, v] of Object.entries(o)) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v); };
  set(values);
  try { fn(); } finally { set(before); }
}

Deno.test("pinningOffAllowed: PINNED_FETCH=off is ignored on a real server", () => {
  withEnv({ PINNED_FETCH: "off", WRIT_TEST: undefined, SUPABASE_URL: "https://abc.supabase.co" }, () => assert.equal(pinningOffAllowed(), false));
  withEnv({ PINNED_FETCH: "off", WRIT_TEST: undefined, SUPABASE_URL: undefined }, () => assert.equal(pinningOffAllowed(), false));
});

Deno.test("pinningOffAllowed: honoured in the tests and on this machine (a Docker name such as kong is not enough)", () => {
  withEnv({ PINNED_FETCH: "off", WRIT_TEST: "1", SUPABASE_URL: "https://abc.supabase.co" }, () => assert.equal(pinningOffAllowed(), true));
  withEnv({ PINNED_FETCH: "off", WRIT_TEST: undefined, SUPABASE_URL: "http://127.0.0.1:54321" }, () => assert.equal(pinningOffAllowed(), true));
  withEnv({ PINNED_FETCH: "off", WRIT_TEST: undefined, SUPABASE_URL: "http://kong:8000" }, () => assert.equal(pinningOffAllowed(), false));
});

Deno.test("pinningOffAllowed: never on unless PINNED_FETCH is off", () => {
  withEnv({ PINNED_FETCH: undefined, WRIT_TEST: "1", SUPABASE_URL: "http://127.0.0.1:54321" }, () => assert.equal(pinningOffAllowed(), false));
});
