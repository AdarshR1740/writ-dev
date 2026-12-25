// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { type ResearchItem } from "../lib/types";
import { MarkdownView, SourceLinks } from "./Links";

describe("MarkdownView", () => {
  const html = (text: string) => render(<MarkdownView text={text} />).container.querySelector(".linked-text")!.innerHTML;
  it("shows headings at their own level, quotes and text formatting", () => {
    expect(html("## Two\n\n##### Five\n\n> said <u>so</u>\n\n~~gone~~")).toBe("<h2>Two</h2><h5>Five</h5><blockquote><p>said <u>so</u></p></blockquote><p><s>gone</s></p>");
  });
  it("shows a list inside a list", () => {
    expect(html("1. a\n   1. b")).toBe("<ol><li>a<ol><li>b</li></ol></li></ol>");
  });
  it("never injects HTML", () => {
    expect(html("<img src=x onerror=alert(1)> [x](javascript:alert(1))")).toBe("<p>&lt;img src=x onerror=alert(1)&gt; [x](javascript:alert(1))</p>");
  });
});

describe("SourceLinks", () => {
  const text = "See [one](https://a.example/x) and [two](https://b.example/y).";
  const items = [{ id: "r1", statement: "A finding", sources: { url: "https://a.example/x/" } }] as unknown as ResearchItem[];
  const card = (t: string, known: ResearchItem[] | null) => render(<SourceLinks text={t} items={known} disabled={false} onChange={() => {}} />).container.querySelector("details");

  it("is a closed card that says how many links are not in the research", () => {
    const details = card(text, items)!;
    expect(details.open).toBe(false);
    expect(details.querySelector("summary")!.textContent).toBe("Sources linked in this section (2)1 not in the research");
    expect(details.textContent).toContain("A finding");
  });
  it("gives no warning when every link is known, or while the research loads", () => {
    expect(card("[one](https://a.example/x)", items)!.querySelector("summary")!.textContent).toBe("Sources linked in this section (1)");
    expect(card(text, null)!.textContent).not.toMatch(/not in/i);
  });
  it("does not show with no links", () => expect(card("Plain", items)).toBeNull());
});
