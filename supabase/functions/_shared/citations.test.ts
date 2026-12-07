// Run with: deno test --allow-env supabase/functions/_shared/
import assert from "node:assert/strict";
import { pageAges, parseFindings, parseQuotedFindings } from "./citations.ts";

Deno.test("parseFindings: one finding per cited paragraph, with the API's own cited text as the quote", () => {
  const f = parseFindings([
    {
      type: "text",
      text: "[practitioner] Acme Foods cut stock-outs by 18% in 2024.",
      citations: [{ type: "web_search_result_location", cited_text: "Stock-outs fell 18%.", url: "https://a.test/x", title: "Acme case" }],
    },
  ]);
  assert.equal(f.length, 1);
  assert.deepEqual(f[0], {
    statement: "Acme Foods cut stock-outs by 18% in 2024.",
    quote: "Stock-outs fell 18%.",
    url: "https://a.test/x",
    title: "Acme case",
    sourceType: "practitioner",
    secondary: false,
    quoteStatus: "cited",
  });
});

Deno.test("parseFindings: reads [secondary], stacked tags and a leading bullet; an unknown tag is dropped but ignored", () => {
  const [f] = parseFindings([
    { type: "text", text: "- [critical][secondary][weird] A survey cited by the page found 40% stalled.", citations: [{ type: "x", cited_text: "40% stalled", url: "https://b.test" }] },
  ]);
  assert.equal(f.sourceType, "critical");
  assert.equal(f.secondary, true);
  assert.equal(f.statement, "A survey cited by the page found 40% stalled.");
});

Deno.test("parseFindings: a paragraph with no citation, an empty citation or too little text gives no finding", () => {
  const out = parseFindings([
    { type: "text", text: "A long claim without any citation attached to it." },
    { type: "text", text: "\n\nA claim whose citation text is blank.", citations: [{ type: "x", cited_text: "   ", url: "https://c.test" }] },
    { type: "text", text: "\n\nShort.", citations: [{ type: "x", cited_text: "q", url: "https://d.test" }] },
    { type: "tool_use", text: "ignored block of another type", citations: [{ type: "x", cited_text: "q" }] },
  ]);
  assert.deepEqual(out, []);
});

Deno.test("parseFindings: a citation that arrives in a later block joins the paragraph it ends", () => {
  const out = parseFindings([
    { type: "text", text: "The market grew 12% in 2025, " },
    { type: "text", text: "driven by retail.", citations: [{ type: "x", cited_text: "grew 12%", url: "https://e.test", title: null, document_title: "Doc E" }] },
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].statement, "The market grew 12% in 2025, driven by retail.");
  assert.equal(out[0].title, "Doc E");
});

Deno.test("parseFindings: joins distinct quotes from the same source and ignores another source's", () => {
  const [f] = parseFindings([
    {
      type: "text",
      text: "Costs rose across the whole sector last year.",
      citations: [
        { type: "x", cited_text: "first passage", url: "https://f.test" },
        { type: "x", cited_text: "first passage", url: "https://f.test" },
        { type: "x", cited_text: "second passage", url: "https://f.test" },
        { type: "x", cited_text: "other site", url: "https://g.test" },
      ],
    },
  ]);
  assert.equal(f.quote, "first passage … second passage");
  assert.equal(f.url, "https://f.test");
});

Deno.test("parseFindings: uses the fallback source when the citation has no url or title", () => {
  const [f] = parseFindings(
    [{ type: "text", text: "A finding with enough words in it.", citations: [{ type: "x", cited_text: "the passage" }] }],
    { url: "https://fallback.test", title: "Fallback" },
  );
  assert.equal(f.url, "https://fallback.test");
  assert.equal(f.title, "Fallback");
});

Deno.test("parseFindings: cuts a long statement and quote to their limits", () => {
  const [f] = parseFindings([{ type: "text", text: "w ".repeat(1000), citations: [{ type: "x", cited_text: "q".repeat(3000), url: "https://h.test" }] }]);
  assert.equal(f.statement.length <= 1200, true);
  assert.equal(f.quote.length, 2000);
});

Deno.test("parseQuotedFindings: reads tag, statement, url and quote, and starts unverified", () => {
  const [f] = parseQuotedFindings(
    `[data] Churn fell to 4.2% in the second quarter of 2025.\nURL: https://a.test/report.\nQUOTE: "Churn fell to 4.2% in Q2."`,
  );
  assert.deepEqual(f, {
    statement: "Churn fell to 4.2% in the second quarter of 2025.",
    quote: "Churn fell to 4.2% in Q2.",
    url: "https://a.test/report",
    title: "https://a.test/report",
    sourceType: "data",
    secondary: false,
    quoteStatus: "unverified",
  });
});

Deno.test("parseQuotedFindings: handles curly quotes, a missing quote and several blocks", () => {
  const out = parseQuotedFindings(
    `[web][secondary] First finding is long enough here.\nURL: https://a.test/1\nQUOTE: “curly quoted”\n\n[official] Second finding is long enough too.\nURL: https://b.test/2`,
  );
  assert.equal(out.length, 2);
  assert.equal(out[0].quote, "curly quoted");
  assert.equal(out[0].secondary, true);
  assert.equal(out[1].quote, "");
  assert.equal(out[1].url, "https://b.test/2");
});

Deno.test("parseQuotedFindings: skips a block with no url, a non-http url or too short a statement", () => {
  const out = parseQuotedFindings(
    [
      "[web] A finding that has no address line at all.",
      "[web] A finding with a bad address line here.\nURL: ftp://x.test/a",
      "[web] Tiny.\nURL: https://short.test",
      // An address in angle brackets is not read as an address, so the finding is skipped rather than kept with a bad link.
      "[web] A finding whose address is wrapped in brackets.\nURL: <https://b.test/2>",
    ].join("\n\n"),
  );
  assert.deepEqual(out, []);
});

Deno.test("pageAges: maps each result url to its page age, from search result blocks only", () => {
  const ages = pageAges([
    { type: "web_search_tool_result", content: [{ url: "https://a.test", page_age: "2 days ago" }, { url: "https://b.test", page_age: null }, { page_age: "x" }] },
    { type: "web_search_tool_result", content: "an error string, not a list" },
    { type: "text", content: [{ url: "https://c.test", page_age: "ignored" }] },
  ]);
  assert.deepEqual([...ages], [["https://a.test", "2 days ago"]]);
});
