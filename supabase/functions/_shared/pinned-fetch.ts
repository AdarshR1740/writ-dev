// A fetch that connects to the address it checked.
//
// Deno's `fetch` looks the host name up again when it connects. A hostile DNS server can answer with a public address for the
// check and a private one for the connection (DNS rebinding). Here we look the name up once, refuse any private answer, connect
// to one of the checked addresses ourselves, and speak HTTP/1.1 over that connection. For https we upgrade the connection with
// the real host name, so the certificate is still checked against the name the person typed, not against the address.
//
// Limits, on purpose: HTTP/1.1 only, no compression (we ask for none and refuse a compressed answer), no redirects (the caller
// sees the 3xx), and the whole body is read into memory up to a cap. Set PINNED_FETCH=off to use the plain `fetch` after the
// same address check (the older, weaker behaviour). That is opt-in: a runtime that lacks the raw-connection APIs fails closed.

import { UserError } from "./cors.ts";
import { isPrivateAddress } from "./ip.ts";
import { logEvent } from "./log.ts";

export interface SafeInit {
  method?: string;
  headers?: HeadersInit;
  body?: string | null;
  signal?: AbortSignal;
  /** The most body bytes to read. One more than this is read so a caller can tell the body was cut. Default 5 MB. */
  maxBytes?: number;
}

const DEFAULT_MAX_BYTES = 5_000_000;
const MAX_HEADER_BYTES = 64 * 1024;
const CONNECT_TIMEOUT_MS = 10_000;
/** Applied when a caller gives no signal, so a slow server cannot hold a request open for ever. */
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_ADDRESSES_TRIED = 3;
const TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Look the name up once and return its addresses, or throw if there are none or any is not public. */
export async function resolvePublic(host: string): Promise<string[]> {
  if (/^[\d.]+$/.test(host) || host.includes(":") || host === "localhost" || !host.includes(".")) {
    throw new UserError("Use a public web address.");
  }
  const [v4, v6] = await Promise.all([
    Deno.resolveDns(host, "A").catch(() => [] as string[]),
    Deno.resolveDns(host, "AAAA").catch(() => [] as string[]),
  ]);
  const addrs = [...v4, ...v6];
  if (addrs.length === 0) throw new UserError("That address doesn't resolve. Check the URL.");
  if (addrs.some(isPrivateAddress)) throw new UserError("Use a public web address.");
  return addrs;
}

// ---------------------------------------------------------------------------
// Reading an HTTP/1.1 response
// ---------------------------------------------------------------------------

/** Buffered reads over a byte stream. */
class ByteReader {
  private reader: ReadableStreamDefaultReader<Uint8Array>;
  private buf: Uint8Array = new Uint8Array(0);
  private ended = false;

  constructor(stream: ReadableStream<Uint8Array>) {
    this.reader = stream.getReader();
  }

  private async fill(): Promise<boolean> {
    if (this.ended) return false;
    const { value, done } = await this.reader.read();
    if (done) {
      this.ended = true;
      return false;
    }
    const next = new Uint8Array(this.buf.length + value.length);
    next.set(this.buf);
    next.set(value, this.buf.length);
    this.buf = next;
    return true;
  }

  /** One line without its line ending, or null at the end of the stream. Fails when the line is longer than `max`. */
  async line(max: number): Promise<string | null> {
    for (;;) {
      const nl = this.buf.indexOf(10);
      if (nl >= 0) {
        const raw = this.buf.subarray(0, nl);
        this.buf = this.buf.subarray(nl + 1);
        return decoder.decode(raw.length && raw[raw.length - 1] === 13 ? raw.subarray(0, raw.length - 1) : raw);
      }
      if (this.buf.length > max) throw new Error("Response header line is too long.");
      if (!(await this.fill())) {
        if (this.buf.length === 0) return null;
        const rest = decoder.decode(this.buf);
        this.buf = new Uint8Array(0);
        return rest;
      }
    }
  }

  /** Up to `n` bytes (fewer only at the end of the stream). */
  async take(n: number): Promise<Uint8Array> {
    const parts: Uint8Array[] = [];
    let got = 0;
    if (this.buf.length > 0) {
      const first = this.buf.subarray(0, Math.min(n, this.buf.length));
      parts.push(first);
      got = first.length;
      this.buf = this.buf.subarray(first.length);
    }
    // Chunks are collected and joined once, so many small reads do not copy the data again and again.
    while (got < n && !this.ended) {
      const { value, done } = await this.reader.read();
      if (done) {
        this.ended = true;
        break;
      }
      const use = value.subarray(0, Math.min(value.length, n - got));
      parts.push(use);
      got += use.length;
      if (use.length < value.length) this.buf = value.subarray(use.length);
    }
    return parts.length === 1 ? parts[0] : join(parts, got);
  }

  cancel() {
    return this.reader.cancel().catch(() => {});
  }
}

function join(chunks: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** Read one response. A body longer than `maxBytes` is cut at `maxBytes + 1` bytes. */
export async function readResponse(stream: ReadableStream<Uint8Array>, method: string, maxBytes: number): Promise<Response> {
  const reader = new ByteReader(stream);
  try {
    let status = 0;
    let interim = 0;
    const headers = new Headers();
    for (;;) {
      const first = await reader.line(MAX_HEADER_BYTES);
      if (first === null) throw new Error("The server closed the connection without answering.");
      const m = /^HTTP\/1\.[01] (\d{3})(?: |$)/.exec(first);
      if (!m) throw new Error("The server did not answer with HTTP.");
      status = Number(m[1]);
      let headerBytes = 0;
      for (const h of [...headers.keys()]) headers.delete(h);
      for (;;) {
        const l = await reader.line(MAX_HEADER_BYTES);
        if (l === null) throw new Error("The response ended inside its headers.");
        if (l === "") break;
        headerBytes += l.length;
        if (headerBytes > MAX_HEADER_BYTES) throw new Error("The response headers are too large.");
        const colon = l.indexOf(":");
        if (colon <= 0) throw new Error("The response has a bad header.");
        headers.append(l.slice(0, colon).trim(), l.slice(colon + 1).trim());
      }
      if (status === 101) throw new Error("Unexpected protocol switch.");
      if (status >= 100 && status < 200) {
        if (++interim > 5) throw new Error("Too many interim responses.");
        continue; // an interim answer: the real one follows
      }
      break;
    }

    const noBody = method === "HEAD" || status === 204 || status === 304;
    if (!noBody) {
      const encoding = (headers.get("content-encoding") ?? "identity").trim().toLowerCase();
      if (encoding !== "identity") throw new Error("The server sent a compressed answer we did not ask for.");
    }

    const cap = maxBytes + 1;
    let body: Uint8Array = new Uint8Array(0);
    if (!noBody) {
      const chunked = /(^|,)\s*chunked\s*$/i.test(headers.get("transfer-encoding") ?? "");
      if (chunked) {
        const parts: Uint8Array[] = [];
        let total = 0;
        for (;;) {
          const sizeLine = await reader.line(1024);
          if (sizeLine === null) throw new Error("The response ended inside a chunk.");
          const sizeText = sizeLine.split(";")[0].trim();
          if (!/^[0-9a-f]{1,8}$/i.test(sizeText)) throw new Error("The response has a bad chunk size.");
          const size = parseInt(sizeText, 16);
          if (size === 0) break; // trailers, if any, are not read
          const want = Math.min(size, cap - total);
          const data = await reader.take(want);
          if (data.length < want) throw new Error("The response ended inside a chunk.");
          parts.push(data);
          total += data.length;
          if (total >= cap || want < size) break; // over the cap: stop reading
          if ((await reader.line(8)) !== "") throw new Error("The response has a bad chunk ending."); // the line ending after the chunk
        }
        body = join(parts, total);
      } else {
        const lengthText = headers.get("content-length");
        if (lengthText !== null) {
          if (!/^\d{1,12}$/.test(lengthText.trim())) throw new Error("The response has a bad length.");
          const body0 = await reader.take(Math.min(Number(lengthText), cap));
          if (body0.length < Math.min(Number(lengthText), cap)) throw new Error("The response ended early.");
          body = body0;
        } else {
          body = await reader.take(cap); // until the server closes the connection
        }
      }
    }

    headers.delete("transfer-encoding");
    headers.delete("content-length");
    return new Response(noBody || status === 205 ? null : body.slice(), { status, headers });
  } finally {
    void reader.cancel();
  }
}

// ---------------------------------------------------------------------------
// Sending a request
// ---------------------------------------------------------------------------

const SKIPPED_HEADERS = new Set(["host", "connection", "content-length", "accept-encoding", "transfer-encoding", "expect", "upgrade"]);

function buildRequest(url: URL, method: string, headers: Headers, body: Uint8Array | null): Uint8Array {
  if (!TOKEN.test(method)) throw new Error("Bad request method.");
  const lines = [`${method} ${url.pathname}${url.search} HTTP/1.1`, `Host: ${url.host}`, "Connection: close", "Accept-Encoding: identity"];
  for (const [name, value] of headers) {
    if (SKIPPED_HEADERS.has(name.toLowerCase())) continue;
    if (!TOKEN.test(name) || /[\r\n\0]/.test(value)) throw new Error("Bad request header.");
    lines.push(`${name}: ${value}`);
  }
  if (body) lines.push(`Content-Length: ${body.length}`);
  const head = encoder.encode(`${lines.join("\r\n")}\r\n\r\n`);
  if (!body) return head;
  const all = new Uint8Array(head.length + body.length);
  all.set(head);
  all.set(body, head.length);
  return all;
}

export interface PinnedTarget extends SafeInit {
  /** The checked address to connect to. */
  ip: string;
  /** Test only: extra trusted certificates for the https handshake. */
  caCerts?: string[];
}

/** A failure to connect or to finish the TLS handshake. Nothing was sent yet, so trying another address is safe. */
export class ConnectError extends Error {}

/** Wait for a connection, but give up on abort or after `ms`. A connection that arrives too late is closed. */
function withLimit<T extends { close(): void }>(p: Promise<T>, signal: AbortSignal | undefined, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const done = () => {
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    const fail = (e: unknown) => {
      if (settled) return;
      done();
      reject(new ConnectError(e instanceof Error ? e.message : String(e), { cause: e }));
    };
    const onAbort = () => fail(signal?.reason ?? new Error("Aborted."));
    const timer = setTimeout(() => fail(new Error("Connection timed out.")), ms);
    signal?.addEventListener("abort", onAbort);
    p.then((c) => {
      if (settled) {
        try {
          c.close();
        } catch { /* already closed */ }
        return;
      }
      done();
      resolve(c);
    }, fail);
  });
}

/** Connect to `target.ip`, send one request for `url`, read the answer, close. Does not check the address: use `safeFetch`. */
export async function pinnedRequest(url: URL, target: PinnedTarget): Promise<Response> {
  const method = (target.method ?? "GET").toUpperCase();
  const tls = url.protocol === "https:";
  const port = url.port ? Number(url.port) : tls ? 443 : 80;
  const body = target.body == null ? null : encoder.encode(target.body);
  const request = buildRequest(url, method, new Headers(target.headers), body);
  const signal = target.signal;
  signal?.throwIfAborted();

  let conn: Deno.Conn | undefined;
  let tcp: Deno.Conn | undefined;
  const onAbort = () => {
    try {
      (conn ?? tcp)?.close();
    } catch { /* already closed */ }
  };
  signal?.addEventListener("abort", onAbort);
  try {
    tcp = await withLimit(Deno.connect({ hostname: target.ip, port }), signal, CONNECT_TIMEOUT_MS);
    conn = tcp;
    // The name given here is the one the certificate must match, and the one sent as the server name.
    if (tls) {
      conn = await withLimit(
        Deno.startTls(tcp as Deno.TcpConn, { hostname: url.hostname, ...(target.caCerts ? { caCerts: target.caCerts } : {}) }),
        signal,
        CONNECT_TIMEOUT_MS,
      );
    }
    const writer = conn.writable.getWriter();
    await writer.write(request);
    writer.releaseLock();
    const res = await readResponse(conn.readable, method, target.maxBytes ?? DEFAULT_MAX_BYTES);
    signal?.throwIfAborted(); // an abort during a body that ends at the close must not look like a whole answer
    return res;
  } catch (err) {
    if (signal?.aborted) throw signal.reason ?? err;
    throw err;
  } finally {
    signal?.removeEventListener("abort", onAbort);
    try {
      (conn ?? tcp)?.close();
    } catch { /* already closed */ }
  }
}

let warned = false;
let warnedOff = false;

// Only the machine itself. Docker names such as "kong" are left out: a self-hosted production stack can use them.
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * PINNED_FETCH=off counts only in the tests (WRIT_TEST=1) or on a local stack (SUPABASE_URL is a local host). On a real
 * server it is ignored, so a stray setting cannot bring back the gap between the name check and the connection.
 */
export function pinningOffAllowed(): boolean {
  if (Deno.env.get("PINNED_FETCH") !== "off") return false;
  if (Deno.env.get("WRIT_TEST") === "1") return true;
  let host = "";
  try { host = new URL(Deno.env.get("SUPABASE_URL") ?? "").hostname; } catch { /* not a web address */ }
  if (LOCAL_HOSTS.has(host)) return true;
  if (!warnedOff) {
    warnedOff = true;
    logEvent("pinned_fetch_off_ignored");
  }
  return false;
}

/** True to connect to the checked address; false only when PINNED_FETCH=off is allowed here. A runtime that cannot do it fails closed. */
function pinningAvailable(): boolean {
  if (pinningOffAllowed()) return false;
  if (typeof Deno.connect === "function" && typeof Deno.startTls === "function") return true;
  if (!warned) {
    warned = true;
    logEvent("pinned_fetch_unavailable");
  }
  throw new UserError("This server cannot fetch that address safely right now.", 502);
}

/**
 * Fetch a public web address. Looks the name up once, refuses private answers, and connects to a checked address.
 * Redirects are not followed: a 3xx is returned for the caller to refuse or follow after its own check.
 */
export async function safeFetch(input: string | URL, init: SafeInit = {}): Promise<Response> {
  const url = new URL(input);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new UserError("Use an http or https address.");
  const addrs = await resolvePublic(url.hostname.toLowerCase());
  if (!pinningAvailable()) {
    const res = await fetch(url, { method: init.method, headers: init.headers, body: init.body, signal: init.signal, redirect: "manual" });
    await resolvePublic(url.hostname.toLowerCase()); // a second look, so a changed answer is at least noticed
    return res;
  }
  let last: unknown;
  for (const ip of addrs.slice(0, MAX_ADDRESSES_TRIED)) {
    try {
      return await pinnedRequest(url, { ...init, ip, signal: init.signal ?? AbortSignal.timeout(DEFAULT_TIMEOUT_MS) });
    } catch (err) {
      // Only a failure to connect is retried on the next address. After the request was sent, a retry could repeat a POST.
      if (!(err instanceof ConnectError) || init.signal?.aborted) throw err;
      last = err;
    }
  }
  throw last ?? new Error("No address to connect to.");
}
