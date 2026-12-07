import { describe, expect, it } from "vitest";
import { MAX_LINKS, parseLinks } from "./links";

describe("parseLinks", () => {
  it("splits on lines, commas and spaces", () => {
    expect(parseLinks("https://a.com\nhttps://b.com, https://c.com https://d.com")).toEqual([
      "https://a.com",
      "https://b.com",
      "https://c.com",
      "https://d.com",
    ]);
  });
  it("drops duplicates and keeps the first order", () => {
    expect(parseLinks("https://a.com https://b.com https://a.com")).toEqual(["https://a.com", "https://b.com"]);
  });
  it("drops anything that is not an http or https link", () => {
    expect(parseLinks("hello ftp://x.com javascript:alert(1) www.a.com https://ok.com")).toEqual(["https://ok.com"]);
  });
  it("accepts http and any letter case in the scheme", () => {
    expect(parseLinks("HTTP://A.COM")).toEqual(["HTTP://A.COM"]);
  });
  it("returns an empty list for empty input", () => {
    expect(parseLinks("")).toEqual([]);
    expect(parseLinks("  \n , ")).toEqual([]);
  });
  it("does not cut the list itself: the caller checks MAX_LINKS", () => {
    const many = Array.from({ length: MAX_LINKS + 3 }, (_, i) => `https://a.com/${i}`).join("\n");
    expect(parseLinks(many)).toHaveLength(MAX_LINKS + 3);
  });
});
