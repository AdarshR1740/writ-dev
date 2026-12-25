import { describe, expect, it } from "vitest";
import { bodyHtml, documentHtml, docxBlob, fileName, inlineHtml, markdown, toBlocks, type ExportPiece } from "./exportDoc";

const piece: ExportPiece = {
  title: "Why twins stall",
  sections: [
    { heading: "The data problem", content: "Most teams stall on **data**, not tools.\n\n- Clean the SKU master\n- Then pick a tool\n\n### What to do first\n\nSee [the survey](https://example.org/s)." },
    { heading: "What it costs", content: "Less than you *think*." },
  ],
};

describe("export", () => {
  it("turns sections into headings, paragraphs and lists", () => {
    expect(toBlocks(piece).map((b) => b.kind)).toEqual(["h2", "p", "ul", "h3", "p", "h2", "p"]);
  });

  it("lists sources in Markdown as text, so a page's title or address cannot add a link of its own", () => {
    const sources = [{ title: "Real](https://bad.example) [x", url: "https://a.example", published: "2025" }, { title: "Script <b>", url: "javascript:alert(1)", published: null }];
    expect(markdown({ title: "T", sections: [], sources })).toContain("1. [Real\\](https://bad.example) \\[x](https://a.example), 2025\n2. Script \\<b\\>\n");
  });

  it("a post planned in beats has its title once, and neither its beats nor a section heading", async () => {
    const section = { heading: "Weekly planning", content: "We cut the audit.", structure: [{ type: "beat", name: "Hook", note: "The three weeks" }] };
    const post: ExportPiece = { title: "Weekly planning", sections: [section] };
    expect(markdown(post)).toBe("# Weekly planning\n\nWe cut the audit.\n");
    expect(bodyHtml(post)).not.toMatch(/<h\d|Hook|three weeks/);
    expect(documentHtml(post).match(/<h1>/g)).toHaveLength(1);
    expect(documentHtml(post)).not.toMatch(/<h2|Hook|three weeks/);
    // Word is built from the same blocks.
    expect(toBlocks(post).map((b) => b.kind)).toEqual(["p"]);
  });

  it("reads numbered lists, #### subheads and tables", () => {
    const rich: ExportPiece = {
      title: "T",
      sections: [{ heading: "H", content: "1. First\n2. Second\n\n#### Small\n\n| Tool | Cost |\n| --- | --- |\n| A | 10 |" }],
    };
    expect(toBlocks(rich).map((b) => b.kind)).toEqual(["h2", "ol", "h4", "table"]);
    const html = bodyHtml(rich);
    expect(html).toContain("<ol>");
    expect(html).toContain("<h4>Small</h4>");
    expect(html).toContain("<th>Tool</th>");
    expect(html).toContain("<td>10</td>");
    const md = markdown(rich);
    expect(md).toContain("1. First");
    expect(md).toContain("#### Small");
    expect(md).toContain("| Tool | Cost |");
    expect(md).toContain("| --- | --- |");
  });

  it("doesn't repeat the title for a single section headed like the piece", () => {
    const one = { title: "Why twins stall", sections: [{ heading: "Why twins stall", content: "Text." }] };
    expect(toBlocks(one)).toEqual([{ kind: "p", text: "Text." }]);
  });

  it("escapes HTML and links only http(s) addresses", () => {
    expect(inlineHtml("<script>alert(1)</script>")).toBe("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(inlineHtml("[x](javascript:alert(1))")).not.toContain("<a");
    expect(inlineHtml("[x](https://a.b/c)")).toBe('<a href="https://a.b/c">x</a>');
    expect(inlineHtml("**bold** and *it*")).toBe("<strong>bold</strong> and <em>it</em>");
  });

  it("reads the editor's backslash escapes, link addresses with brackets, and escaped pipes", () => {
    expect(inlineHtml("Use snake\\_case and 2\\*3 and 4\\*5.")).toBe("Use snake_case and 2*3 and 4*5.");
    expect(inlineHtml("See [the page](https://en.wikipedia.org/wiki/Foo_(bar)) now.")).toBe('See <a href="https://en.wikipedia.org/wiki/Foo_(bar)">the page</a> now.');
    const piece2: ExportPiece = { title: "T", sections: [{ heading: "H", content: "| A | b \\| c |\n| --- | --- |\n| 1 | 2 |" }] };
    expect(toBlocks(piece2)[1]).toEqual({ kind: "table", rows: [["A", "b \\| c"], ["1", "2"]] });
    expect(bodyHtml(piece2)).toContain("<th>b | c</th>");
    expect(markdown(piece2)).toContain("| A | b \\| c |");
  });

  it("builds body HTML with sources and the disclosure line", () => {
    const html = bodyHtml({ ...piece, sources: [{ title: "Survey", url: "https://example.org/s", published: "2025" }], disclosure: "Written by our team." });
    expect(html).toContain("<h2>The data problem</h2>");
    expect(html).toContain("<li>Clean the SKU master</li>");
    expect(html).toContain('<h2>Sources</h2>');
    expect(html).toContain('<a href="https://example.org/s">Survey</a>, 2025');
    expect(html.trim().endsWith("<p><em>Written by our team.</em></p>")).toBe(true);
    expect(html).not.toContain("<h1>");
  });

  it("links a source only to a web address", () => {
    const html = bodyHtml({ ...piece, sources: [{ title: "Bad", url: "javascript:alert(1)", published: null }] });
    expect(html).toContain("<li>Bad</li>");
  });

  it("puts the meta title and description in the document head", () => {
    const doc = documentHtml({ ...piece, metaTitle: "Twins <stall>", metaDescription: 'Say "why"' });
    expect(doc).toContain("<title>Twins &lt;stall&gt;</title>");
    expect(doc).toContain('content="Say &quot;why&quot;"');
  });

  it("writes Markdown and safe file names", () => {
    expect(markdown(piece)).toMatch(/^# Why twins stall\n\n## The data problem\n\nMost teams/);
    expect(fileName("Why twins stall: a 2026 view!", "docx")).toBe("why-twins-stall-a-2026-view.docx");
  });
});

describe("sub-headings (level 3 sections)", () => {
  const nested: ExportPiece = {
    title: "T",
    sections: [
      { heading: "Emerging technologies", content: "Opening." },
      { heading: "Quantum", content: "Deep dive.\n\n#### Detail\n\nMore.", level: 3 },
      { heading: "Next", content: "Text.", level: 2 },
    ],
  };
  it("exports a level 3 section's heading as an H3 and keeps the rest in order", () => {
    expect(toBlocks(nested).map((b) => b.kind)).toEqual(["h2", "p", "h3", "p", "h4", "p", "h2", "p"]);
    const html = bodyHtml(nested);
    expect(html).toContain("<h3>Quantum</h3>");
    expect(html).toContain("<h2>Next</h2>");
  });
  it("treats a section without a level as a main heading, as before", () => {
    expect(toBlocks(piece).filter((b) => b.kind === "h2").length).toBe(2);
  });
});

describe("quotes, nested lists, underline and strikethrough", () => {
  const rich: ExportPiece = {
    title: "T",
    sections: [{ heading: "T", content: "## Part\n\n1. one\n   1. a\n      1. i\n2. two\n\n> A <u>quote</u>\n\n##### Five\n\n~~old~~ R&amp;D\n\n1. again" }],
  };
  it("goes to HTML with the editor's numbering", () => {
    expect(bodyHtml(rich).replace(/\n\s*/g, "")).toBe(
      '<h2>Part</h2><ol><li>one<ol type="a"><li>a<ol type="i"><li>i</li></ol></li></ol></li><li>two</li></ol>'
      + "<blockquote><p>A <u>quote</u></p></blockquote><h5>Five</h5><p><s>old</s> R&amp;D</p><ol><li>again</li></ol>");
  });
  it("goes to Markdown unchanged", () => {
    expect(markdown(rich)).toBe(`# T\n\n${rich.sections[0].content}\n`);
  });
  it("goes to Word as real lists that restart, with levels, a quote and the marks", async () => {
    const { default: JSZip } = await import("jszip");
    const zip = await JSZip.loadAsync(await (await docxBlob(rich)).arrayBuffer());
    const xml = await zip.file("word/document.xml")!.async("string");
    const levels = [...xml.matchAll(/<w:ilvl w:val="(\d)"\/><w:numId w:val="(\d+)"\/>/g)].map((m) => [Number(m[1]), m[2]]);
    expect(levels.map((l) => l[0])).toEqual([0, 1, 2, 0, 0]);
    expect(levels[0][1]).toBe(levels[3][1]);
    expect(levels[4][1]).not.toBe(levels[0][1]);
    expect(xml).toContain("<w:u ");
    expect(xml).toContain("<w:strike/>");
    expect(xml).toContain("Heading4");
    expect(xml).toMatch(/<w:pBdr><w:left /);
    expect(xml).toContain("R&amp;D");
    expect(await zip.file("word/numbering.xml")!.async("string")).toContain("lowerLetter");
  });
});
