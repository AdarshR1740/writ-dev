// Fetching public web pages safely: used for URL sources, quote
// verification, and checking local-model endpoints.

import { UserError } from "./cors.ts";
import { resolvePublic, safeFetch } from "./pinned-fetch.ts";

// Sites that block automated fetching. Users paste these instead.
export const PASTE_ONLY_DOMAINS = [
  "linkedin.com",
  "x.com",
  "twitter.com",
  "facebook.com",
  "instagram.com",
  "threads.net",
  "tiktok.com",
];

const MAX_BYTES = 3_000_000;
const TIMEOUT_MS = 15_000;

export function isPasteOnly(host: string): boolean {
  return PASTE_ONLY_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
}

/** Refuse a host that does not resolve or has any private address. `safeFetch` repeats this and then connects to the checked address. */
export async function assertPublicHost(host: string): Promise<void> {
  await resolvePublic(host);
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      // A code above the last character makes fromCodePoint throw.
      return code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    const name = e.toLowerCase();
    return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : m;
  });
}

// The page comes from anyone, so none of this may search the same text again and again: a pattern such as <meta[^>]+name= takes
// minutes on a page made to be slow. Each step below moves forward only.

/** Small letters for A to Z only, so that every position stays the same as in the original. */
const lowerAscii = (s: string) => s.replace(/[A-Z]+/g, (m) => m.toLowerCase());

/** The text from the first `open` to the first `close` after it (or the last, with `last`), both included. */
function between(html: string, low: string, open: string, close: string, last = false): string | null {
  const from = low.indexOf(open);
  if (from < 0) return null;
  const to = last ? low.lastIndexOf(close) : low.indexOf(close, from + open.length);
  return to < from + open.length ? null : html.slice(from, to + close.length);
}

/** The value of `attr` in the first tag that has it, after a match of `key` when one is given. */
function tagValue(html: string, low: string, open: string, attr: RegExp, key?: RegExp): string {
  let at = low.indexOf(open);
  while (at >= 0) {
    const close = low.indexOf(">", at);
    const end = close < 0 ? html.length : close;
    const tag = html.slice(at + open.length, end);
    const from = key ? tag.search(key) : 0;
    const value = from < 0 ? undefined : [...tag.slice(from).matchAll(attr)].pop()?.[1];
    if (value) return value;
    at = low.indexOf(open, end);
  }
  return "";
}

/** Replaces each tag that starts with `start`, up to its ">". A tag that never ends stays, and so does all after it. */
function replaceTags(s: string, start: RegExp, by: (m: RegExpExecArray) => string): string {
  const out: string[] = [];
  let done = 0;
  start.lastIndex = 0;
  for (let m = start.exec(s); m; m = start.exec(s)) {
    const end = s.indexOf(">", m.index + m[0].length);
    if (end < 0) break;
    out.push(s.slice(done, m.index), by(m));
    done = start.lastIndex = end + 1;
  }
  return out.join("") + s.slice(done);
}

/** Leaves out these elements with all that is in them. "!--" stands for a comment. One that never ends stays, or with
 * `toEnd` takes the rest of the page with it, as in a browser. */
function dropBlocks(html: string, names: string, toEnd = false): string {
  const low = lowerAscii(html);
  const start = new RegExp(`<(${names})`, "g");
  const unclosed = new Set<string>();
  const out: string[] = [];
  let done = 0;
  for (let m = start.exec(low); m; m = start.exec(low)) {
    if (unclosed.has(m[1])) continue;
    const close = m[1] === "!--" ? /--(?=>)/g : new RegExp(`</${m[1]}(?=[\\s/>])`, "g");
    close.lastIndex = m.index + m[0].length;
    const end = close.exec(low) ? low.indexOf(">", close.lastIndex) : -1;
    if (end < 0) {
      if (toEnd) return out.join("") + html.slice(done, m.index);
      unclosed.add(m[1]);
      continue;
    }
    out.push(html.slice(done, m.index), " ");
    done = start.lastIndex = end + 1;
  }
  return out.join("") + html.slice(done);
}

const ANY_TAG = /<(?=[^>])/g;

/** Turn page HTML into plain text with headings and list items kept. */
export function htmlToText(html: string): { title: string; text: string; published: string } {
  const low = lowerAscii(html);
  const titleTag = between(html, low, "<title", "</title>");
  const titleFrom = titleTag?.indexOf(">") ?? -1;
  // In "<title</title>" the only ">" is that of the closing tag.
  const title = titleTag && titleFrom < titleTag.length - 1 ? decodeEntities(titleTag.slice(titleFrom + 1, -"</title>".length).trim()) : "";
  const published =
    tagValue(html, low, "<meta", /content=["']([^"']+)["']/gi, /(?:property|name)=["'](?:article:published_time|date|pubdate)["']/i) ||
    tagValue(html, low, "<time", /datetime=["']([^"']+)["']/gi);
  let body = between(html, low, "<article", "</article>") ?? between(html, low, "<main", "</main>") ??
    between(html, low, "<body", "</body>", true) ?? html;
  body = dropBlocks(body, "script|style|noscript|svg|nav|footer|header|aside|form|iframe");
  body = dropBlocks(body, "!--");
  body = replaceTags(body, /<h([1-6])/gi, (m) => `\n\n${"#".repeat(Number(m[1]))} `);
  body = replaceTags(body, /<li/gi, () => "\n- ");
  body = replaceTags(body, /<(?:br|\/p|\/div|\/h[1-6]|\/li|\/tr|\/blockquote)/gi, () => "\n");
  body = replaceTags(body, ANY_TAG, () => " ");
  const text = decodeEntities(body)
    .split("\n")
    .map((l) => l.replace(/[ \t\u00a0]+/g, " ").trim())
    .filter((l, i, arr) => l !== "" || (i > 0 && arr[i - 1] !== ""))
    .join("\n")
    .trim();
  return { title, text, published };
}

/** All the words of a page, to look for a quote in: also what is outside the main article. Not for reading. */
export function htmlToWords(html: string): string {
  return decodeEntities(replaceTags(dropBlocks(html, "!--|script|style", true), ANY_TAG, () => " "));
}

export type PageResult =
  | { ok: true; url: string; title: string; text: string; published: string }
  | { ok: false; paste: boolean; reason: string; redirect?: string | null };

type Loaded = { ok: true; url: string; body: string; plain: boolean } | Extract<PageResult, { ok: false }>;

/** Loads one public address, without following a redirect. Never throws for site problems. */
async function load(raw: string, timeoutMs = TIMEOUT_MS, maxBytes = MAX_BYTES): Promise<Loaded> {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new UserError("Enter a full web address, starting with https://");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new UserError("Use an http or https address.");
  const host = url.hostname.toLowerCase();
  if (isPasteOnly(host)) return { ok: false, paste: true, reason: `${host} blocks automated fetching. Paste the text instead.` };
  await assertPublicHost(host); // a refusal here is shown as it is, not as "didn't respond"

  let res: Response;
  try {
    res = await safeFetch(url, {
      maxBytes,
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; WriterBot/1.0)", Accept: "text/html,text/plain" },
    });
  } catch {
    return { ok: false, paste: true, reason: "The page didn't respond. Paste the text instead." };
  }
  if (res.status >= 300 && res.status < 400) {
    const next = res.headers.get("location");
    return { ok: false, paste: false, redirect: next ? new URL(next, url).toString() : null, reason: "This address redirects. Try the final address." };
  }
  if (!res.ok) return { ok: false, paste: true, reason: `The site answered ${res.status}. Paste the text instead.` };
  const type = res.headers.get("content-type") ?? "";
  if (!/text\/html|text\/plain|application\/xhtml/i.test(type)) {
    return { ok: false, paste: true, reason: "That address isn't a web page. Upload the file instead." };
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength > maxBytes) return { ok: false, paste: true, reason: "The page is too large to fetch. Paste the part you need." };
  return { ok: true, url: url.toString(), body: new TextDecoder().decode(buf), plain: type.includes("text/plain") };
}

const NO_TEXT = { ok: false, paste: true, reason: "Couldn't find readable text on the page (it may need a browser to load). Paste the text instead." } as const;

/** Fetch a public page as readable text. Never throws for site problems. */
export async function fetchPage(raw: string): Promise<PageResult> {
  const got = await load(raw);
  if (!got.ok) return got;
  const page = got.plain ? { title: "", text: got.body.trim(), published: "" } : htmlToText(got.body);
  return page.text.length < 200 ? NO_TEXT : { ok: true, url: got.url, ...page };
}

/** The same site: with or without "www", and never from https back to http. */
function sameSite(from: string, to: string): boolean {
  const [a, b] = [new URL(from), new URL(to)];
  const host = (u: URL) => u.hostname.toLowerCase().replace(/^www\./, "");
  return host(a) === host(b) && a.port === b.port && (b.protocol === "https:" || b.protocol === a.protocol);
}

const MAX_REDIRECTS = 3;
/** Less than for a source: several pages are read in one call. */
const MAX_WORDS_BYTES = 2_000_000;

/** All the words of a public page, to look for quotes in. Follows a redirect to the same site; each address is checked like the first. */
export async function fetchWords(raw: string, deadline: number): Promise<{ ok: true; words: string } | { ok: false; reason: string }> {
  let url = raw;
  for (let hop = 0; ; hop += 1) {
    const got = await load(url, Math.max(1, Math.min(TIMEOUT_MS, deadline - Date.now())), MAX_WORDS_BYTES);
    if (got.ok) {
      const words = got.plain ? got.body : htmlToWords(got.body);
      return words.trim().length < 200 ? NO_TEXT : { ok: true, words };
    }
    if (!got.redirect) return got;
    if (!sameSite(url, got.redirect)) return { ok: false, reason: "The address leads to another site." };
    if (hop === MAX_REDIRECTS) return { ok: false, reason: "The address redirects too many times." };
    url = got.redirect;
  }
}

/** Normalise text for quote matching: case, whitespace, quotes and dashes. As plain_text() in the database. */
export function normalise(s: string): string {
  return s.toLowerCase().replace(/[\u2018-\u201b]/g, "'").replace(/[\u201c-\u201f]/g, '"').replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/\s+/g, " ").trim();
}

// A minus sign before a number is written as U+2212 here and counts as part of the number, so "4" is not found in "-4".
const WORD = /[\p{L}\p{M}\p{N}_\u2212]/u;
/** The marks around a quote, but not the sign or the point of a number at its start. */
const OUTER = /^(?:[\s"',;:!?()[\]\u2026]|-(?!\.?[0-9])|\.(?![0-9]))+|[\s"'.,;:!?()[\]\u2026-]+$/g;
const MAX_QUOTE = 2000;
const MAX_TRIES = 1000;

/** The form in which quotes are compared: signed numbers marked, and no space next to a mark, because a page can have a tag there. */
const compact = (normal: string) => normal
  .replace(/(^|[ ("'])-(?=\.?[0-9])/g, "$1\u2212").replace(/(^|[ ("'\u2212])\.(?=[0-9])/g, "$10.")
  .replace(/ (?='s(?![\p{L}\p{N}]))/gu, "")
  .replace(/ ?([^\p{L}\p{M}\p{N}_\u2212' ]) ?/gu, "$1");

/** Prepares a text once, and answers for each quote whether it is there: whole words, whole numbers, and at least 12 characters. */
export function quoteFinder(text: string): (quote: string) => boolean {
  const body = compact(normalise(text));
  const at = (i: number) => body[i] ?? "";
  const word = (i: number) => WORD.test(at(i));
  const digit = (i: number) => /[0-9]/.test(at(i));
  // Between these two characters and the one in the middle, a number or a word goes on: "4.5", "4,000", "can't".
  const joined = (i: number) => (digit(i - 1) && /[.,:]/.test(at(i)) && digit(i + 1)) || (word(i - 1) && at(i) === "'" && word(i + 1));
  return (quote) => {
    if (quote.length > MAX_QUOTE) return false;
    const q = compact(normalise(quote).replace(OUTER, ""));
    if (q.length < 12) return false;
    // "4 000" is one number.
    const endsInNumber = /(?:^|[^0-9])[0-9]{1,3}$/.test(q);
    const startsInNumber = /^[0-9]{3}(?![0-9])/.test(q);
    let from = body.indexOf(q);
    for (let tries = 0; from >= 0 && tries < MAX_TRIES; tries += 1) {
      const end = from + q.length;
      const cut = (word(from) && word(from - 1)) || (word(end - 1) && word(end)) || joined(from - 1) || joined(end) ||
        (endsInNumber && /^ [0-9]{3}(?![0-9])/.test(body.slice(end, end + 5))) ||
        (startsInNumber && /(?:^|[^0-9])[0-9]{1,3} $/.test(body.slice(Math.max(0, from - 5), from)));
      if (!cut) return true;
      // The quote can only start again after this word.
      let next = from + 1;
      while (word(next - 1) && word(next)) next += 1;
      from = body.indexOf(q, next);
    }
    return false;
  };
}

/** True when the quote is in the text, word for word. */
export function quoteFound(quote: string, text: string): boolean {
  return quoteFinder(text)(quote);
}
