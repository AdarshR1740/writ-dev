// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { MarkdownView } from "./Links";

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
