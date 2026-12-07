// Run with: deno test --allow-env supabase/functions/_shared/
import assert from "node:assert/strict";
import { UserError } from "./cors.ts";
import { fetchPage, htmlToText, isPasteOnly, normalise, PASTE_ONLY_DOMAINS, quoteFound } from "./web.ts";

Deno.test("isPasteOnly: a blocked site and its subdomains, not look-alikes", () => {
  for (const d of PASTE_ONLY_DOMAINS) {
    assert.equal(isPasteOnly(d), true, d);
    assert.equal(isPasteOnly(`www.${d}`), true, `www.${d}`);
  }
  assert.equal(isPasteOnly("notlinkedin.com"), false);
  assert.equal(isPasteOnly("linkedin.com.evil.test"), false);
  assert.equal(isPasteOnly("example.com"), false);
});

Deno.test("htmlToText: title, entities and the published date", () => {
  const r = htmlToText(
    `<html><head><title> Tom &amp; Jerry &#39;24 </title><meta property="article:published_time" content="2026-03-05"></head>
     <body><p>Hello</p></body></html>`,
  );
  assert.equal(r.title, "Tom & Jerry '24");
  assert.equal(r.published, "2026-03-05");
});

Deno.test("htmlToText: falls back to a time tag for the date", () => {
  assert.equal(htmlToText(`<body><time datetime="2026-01-02">x</time></body>`).published, "2026-01-02");
  assert.equal(htmlToText(`<body>none</body>`).published, "");
});

Deno.test("htmlToText: keeps headings and list items, drops scripts, nav and comments", () => {
  const { text } = htmlToText(
    `<body><nav>Menu</nav><script>alert(1)</script><!-- hidden --><h2>Part</h2><p>One</p><ul><li>a</li><li>b</li></ul><footer>Foot</footer></body>`,
  );
  // Each list item ends with a line break and the next starts with one, so items are a blank line apart.
  assert.equal(text, "## Part\nOne\n\n- a\n\n- b");
  assert.ok(!text.includes("Menu") && !text.includes("alert") && !text.includes("hidden") && !text.includes("Foot"));
});

Deno.test("htmlToText: prefers article, then main, over the rest of the page", () => {
  assert.equal(htmlToText(`<body><div>Side</div><article><p>Story</p></article></body>`).text, "Story");
  assert.equal(htmlToText(`<body><div>Side</div><main><p>Core</p></main></body>`).text, "Core");
});

Deno.test("htmlToText: collapses spaces and blank lines", () => {
  assert.equal(htmlToText(`<body><p>a   \t b</p><p></p><p></p><p>c</p></body>`).text, "a b\n\nc");
});

Deno.test("htmlToText: a bad numeric entity stays as written", () => {
  assert.equal(htmlToText(`<body><p>&unknown; &#x41;</p></body>`).text, "&unknown; A");
});

Deno.test("normalise: case, curly quotes, dashes and spacing", () => {
  assert.equal(normalise("  It’s  “Good” — Really\n"), `it's "good" - really`);
});

Deno.test("quoteFound: matches a quote after normalising", () => {
  const text = "Revenue grew\n 18% in the year — a record for us.";
  assert.equal(quoteFound("revenue grew 18% in the year - a record", text), true);
});

Deno.test("quoteFound: ignores punctuation at the ends and refuses short or missing quotes", () => {
  assert.equal(quoteFound(`"Revenue grew 18%."`, "Revenue grew 18% in 2026"), true);
  assert.equal(quoteFound("too short", "too short here"), false); // under 12 characters
  assert.equal(quoteFound("this was never said here", "something else"), false);
});

Deno.test("fetchPage: refuses a bad address and a non-web protocol", async () => {
  await assert.rejects(fetchPage("not a url"), (e) => e instanceof UserError && /full web address/.test(e.message));
  await assert.rejects(fetchPage("ftp://example.com/x"), (e) => e instanceof UserError && /http or https/.test(e.message));
});

Deno.test("fetchPage: a paste-only site is answered without any request", async () => {
  const r = await fetchPage("https://www.linkedin.com/posts/abc");
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.paste, true);
    assert.match(r.reason, /www\.linkedin\.com blocks automated fetching/);
  }
});
