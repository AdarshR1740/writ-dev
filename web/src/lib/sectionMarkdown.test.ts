import { describe, expect, it } from "vitest";
import { MarkdownManager } from "@tiptap/markdown";
import { blocksToMarkdown, parseBlocks, parseInline, type Block } from "./sectionMarkdown";
import { richExtensions } from "./richExtensions";

const p = (text: string): Block => ({ kind: "p", text });

describe("parseBlocks", () => {
  it("nests lists by their indent, with two or three spaces", () => {
    const want: Block[] = [{ kind: "ol", items: [
      [p("one"), { kind: "ol", items: [[p("a"), { kind: "ul", items: [[p("dot")]] }], [p("b")]] }],
      [p("two")],
    ] }];
    expect(parseBlocks("1. one\n   1. a\n      - dot\n   2. b\n2. two")).toEqual(want);
    expect(parseBlocks("1. one\n  1. a\n    - dot\n  2. b\n2. two")).toEqual(want);
  });
  it("keeps one list across blank lines, and starts a new one when the kind changes", () => {
    expect(parseBlocks("1. a\n\n2. b\n\n- c").map((b) => (b.kind === "ol" || b.kind === "ul" ? [b.kind, b.items.length] : b.kind))).toEqual([["ol", 2], ["ul", 1]]);
  });
  it("keeps a second paragraph inside its item, and a list's own start", () => {
    expect(parseBlocks("3. a\n\n   more\n4. b")).toEqual([{ kind: "ol", start: 3, items: [[p("a"), p("more")], [p("b")]] }]);
  });
  it("keeps an empty item", () => {
    expect(parseBlocks("- a\n- \n- b")).toEqual([{ kind: "ul", items: [[p("a")], [], [p("b")]] }]);
    expect(parseBlocks("1. a\n2.\n3. b")).toEqual([{ kind: "ol", items: [[p("a")], [], [p("b")]] }]);
  });
  it("reads quotes with what is inside them", () => {
    expect(parseBlocks("> one\n>\n> - x\n\nafter")).toEqual([{ kind: "quote", blocks: [p("one"), { kind: "ul", items: [[p("x")]] }] }, p("after")]);
  });
  it("starts a list or a heading right after a line of text, but not at a year", () => {
    expect(parseBlocks("Intro:\n- a\n- b").map((b) => b.kind)).toEqual(["p", "ul"]);
    expect(parseBlocks("It began in\n2026. Then it grew.")).toEqual([p("It began in\n2026. Then it grew.")]);
  });
  it("leaves other marks as text", () => {
    expect(parseBlocks("# One\n\n###### Six\n\n-dash\n\n#tag")).toEqual([p("# One"), p("###### Six"), p("-dash"), p("#tag")]);
  });
  it("writes back what the editor writes", () => {
    const manager = new MarkdownManager({ extensions: richExtensions() });
    const md = "Intro.\n\n## Two\n\n##### Five\n\n1. one\n   1. a\n      - dot\n   2. b\n2. two\n\n   more\n\n> quote\n>\n> - x\n\n- a\n  - b";
    expect(manager.serialize(manager.parse(md))).toBe(md);
    expect(blocksToMarkdown(parseBlocks(md))).toBe(md);
  });
  it("reads hostile text of the largest size without freezing or overflowing", () => {
    const n = 60_000;
    const cases = ["[".repeat(n), "<u>".repeat(n / 3), "*a**b".repeat(n / 5), "~~ ".repeat(n / 3), "***a* ".repeat(n / 6), "***a** ".repeat(n / 7), "<em><s>".repeat(n / 7), "**a ".repeat(n / 4), `|a|\n|--|${" ".repeat(n)}x`,
      `## a${" ".repeat(n)}b`, ">".repeat(n), "- ".repeat(n / 2) + "x", "1. a\n".repeat(n / 5)];
    for (const text of cases) {
      const started = performance.now();
      for (const b of parseBlocks(text)) if ("text" in b) parseInline(b.text);
      expect(performance.now() - started, text.slice(0, 12)).toBeLessThan(1500);
    }
  });
});

describe("parseInline", () => {
  const t = (text: string) => ({ kind: "text" as const, text });
  it("nests marks", () => {
    expect(parseInline("**a *b* <u>c</u>** ~~d~~ ***e***")).toEqual([
      { kind: "strong", children: [t("a "), { kind: "em", children: [t("b")] }, t(" "), { kind: "u", children: [t("c")] }] },
      t(" "), { kind: "s", children: [t("d")] }, t(" "), { kind: "strong", children: [{ kind: "em", children: [t("e")] }] },
    ]);
  });
  it("reads bold and italic that start or end at different places", () => {
    const em = (x: string) => ({ kind: "em" as const, children: [t(x)] });
    const strong = (x: string) => ({ kind: "strong" as const, children: [t(x)] });
    expect(parseInline("***aa* bb**")).toEqual([{ kind: "strong", children: [em("aa"), t(" bb")] }]);
    expect(parseInline("***aa** bb*")).toEqual([{ kind: "em", children: [strong("aa"), t(" bb")] }]);
    expect(parseInline("*aa **bb***")).toEqual([{ kind: "em", children: [t("aa "), strong("bb")] }]);
    expect(parseInline("**aa *bb*** <em>cc</em>")).toEqual([{ kind: "strong", children: [t("aa "), em("bb")] }, t(" "), em("cc")]);
  });
  it("reads the editor's escapes and entities as plain characters", () => {
    expect(parseInline("R&amp;D \\~\\~x\\~\\~ 5 &lt; 6 &lt;u&gt;")).toEqual([t("R&D ~~x~~ 5 < 6 <u>")]);
  });
  it("keeps marks inside a link's words", () => {
    expect(parseInline("[~~l~~](https://a.b)")).toEqual([{ kind: "link", url: "https://a.b", children: [{ kind: "s", children: [t("l")] }] }]);
  });
});
