// Run with: deno test --allow-env supabase/functions/_shared/
import assert from "node:assert/strict";
import { UserError } from "./cors.ts";
import { fetchPage, htmlToText, htmlToWords, isPasteOnly, normalise, PASTE_ONLY_DOMAINS, quoteFound } from "./web.ts";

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

Deno.test("htmlToText: a character code that does not exist stays as written", () => {
  assert.equal(htmlToText(`<body><p>&#99999999; &#x110000; ok</p></body>`).text, "&#99999999; &#x110000; ok");
});

Deno.test("htmlToText: odd and broken tags", () => {
  assert.equal(htmlToText(`<title</title><body>x</body>`).title, "");
  assert.equal(htmlToText(`<body><p>a</p><script>never closed <b>b</b></body>`).text, "a\nnever closed b");
  assert.equal(htmlToText(`<body><p>5 < 6</p><p>end <b`).text, "5 end <b");
  assert.equal(htmlToText(`<META content="no" name="x"><meta NAME='date' data-x="1" Content='2026-02-03'><p>t</p>`).published, "2026-02-03");
  assert.equal(htmlToText(`<p>\u0130 <SCRIPT>no</SCRIPT>yes</p>`).text, "\u0130 yes"); // a letter that gets longer in small letters
});

Deno.test("htmlToText and htmlToWords: a page made to be slow is read in under 2 seconds", () => {
  for (const part of ["<", "<title>", "<article", "<main", "<script>", "<!--", `<meta name="date" `, `<meta name="date" >`, "<time ", "<h1", "<li", "</p", "\n", "&", `content="`, "<script></script", "<script></script ", "<style>"]) {
    const page = "<p>x</p>" + (part.startsWith("content") ? `<meta name="date" ` : "") + part.repeat(Math.floor(3_000_000 / part.length));
    for (const [name, read] of [["htmlToText", htmlToText], ["htmlToWords", htmlToWords]] as const) {
      const start = performance.now();
      read(page);
      const ms = performance.now() - start;
      assert.ok(ms < 2000, `${name} took ${Math.round(ms)} ms on ${part}`);
    }
  }
});

Deno.test("htmlToWords: the whole page, without scripts, styles and comments", () => {
  const words = htmlToWords(`<body><aside>Side</aside><article>Story</article><footer>Foot</footer><script>a()</script><style>b</style><!-- c --></body>`);
  assert.equal(normalise(words), "side story foot");
});

Deno.test("htmlToWords: a closing tag with a space, and a script inside a comment", () => {
  assert.equal(normalise(htmlToWords(`<script>var x="invented"</script >real`)), "real");
  assert.equal(normalise(htmlToWords(`<script>invented</script x>real<script>invented</script/> page`)), "real page");
  assert.equal(normalise(htmlToWords(`<p>real</p><script>invented`)), "real");
  assert.equal(normalise(htmlToWords(`<p>real &constructor;</p><!-- invented`)), "real &constructor;");
  assert.equal(normalise(htmlToWords(`<!-- <script> -->the real quote<script></script>`)), "the real quote");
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

Deno.test("quoteFound: a tag inside the quote does not hide it", () => {
  const words = htmlToWords(`<p>Revenue grew <b>18%</b>, a <a href="/r">record</a> (the <i>best</i>).</p>`);
  assert.equal(quoteFound("Revenue grew 18%, a record (the best).", words), true);
});

Deno.test("quoteFound: whole words and whole numbers only", () => {
  assert.equal(quoteFound("the growth was 4", "The growth was 4.5 percent"), false);
  assert.equal(quoteFound("the growth was 4", "The growth was 40 percent"), false);
  assert.equal(quoteFound("the growth was 4", "The growth was 4,000"), false);
  assert.equal(quoteFound("the growth was 4", "The growth was 4. Then it fell."), true);
  assert.equal(quoteFound("5 percent of all firms", "4.5 percent of all firms"), false);
  assert.equal(quoteFound("art of the deal", "the smart of the deal"), false);
  assert.equal(quoteFound("art of the deal", "the smart of the deal, the art of the deal"), true);
  assert.equal(quoteFound("grew fast in May", "grewfast in May"), false);
  assert.equal(quoteFound("\u00e9lan vital was here", "The \u00e9lan vital was here."), true);
});

Deno.test("quoteFound: signs, decimals, short forms and spaced thousands", () => {
  const no: [string, string][] = [
    ["-4 percent over the year", "it grew 4 percent over the year"], ["4 points in a single year", "margin moved -4 points in a single year"],
    ["it rose by .5 percent", "it rose by 5 percent"], ["5 percent of the total", "only .5 percent of the total"],
    ["the product can", "the product can't scale"], ["we raised about 4", "we raised about 4 000 dollars"],
    [`"-4 percent over the year"`, "it grew 4 percent over the year"], ["5 percent over the year", "it moved -.5 percent over the year"],
    ["4 percent over the year", `it said "-4 percent over the year"`], ["000 dollars were raised", "4 000 dollars were raised"],
  ];
  for (const [quote, text] of no) assert.equal(quoteFound(quote, text), false, `${quote} | ${text}`);
  const yes: [string, string][] = [
    ["margin moved -4 points", "The margin moved \u22124 points."], ["the product can't scale", "They said 'the product can\u2019t scale' twice"],
    ["the product can scale", "They said 'the product can scale' twice"], ["sales in 2020 were flat", "Sales in 2020 were flat"],
    ["we counted in 2020", "We counted in 2020 500 firms"], ["the company's own figures", "the company 's own figures"],
    ["between 2020-2024 it fell", "between 2020 \u2013 2024 it fell"],
  ];
  for (const [quote, text] of yes) assert.equal(quoteFound(quote, text), true, `${quote} | ${text}`);
});

Deno.test("quoteFound: a long repeated quote on a long repeated page is quick", () => {
  const start = performance.now();
  assert.equal(quoteFound("a".repeat(2000), "a".repeat(3_000_000)), false);
  assert.equal(quoteFound("1.".repeat(900) + "1", "1.".repeat(1_500_000)), false);
  assert.equal(quoteFound(`a${".".repeat(60_000)}b`, "a b"), false);
  assert.ok(performance.now() - start < 2000);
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
