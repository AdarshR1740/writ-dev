import { describe, expect, it } from "vitest";
import { escapeCell } from "./docs-build.js";

describe("escapeCell", () => {
  it("escapes a pipe so it cannot split a table cell", () => {
    expect(escapeCell("a | b")).toBe("a \\| b");
  });
  it("escapes a backslash first, so an escaped pipe in the source cannot reopen the cell", () => {
    expect(escapeCell("a\\|b")).toBe("a\\\\\\|b");
    expect(escapeCell("path\\to")).toBe("path\\\\to");
  });
  it("joins lines with a space", () => {
    expect(escapeCell("one\ntwo")).toBe("one two");
    expect(escapeCell("one\r\ntwo\u2028three")).toBe("one two three");
  });
  it("leaves plain text alone", () => {
    expect(escapeCell("string | null")).toBe("string \\| null");
    expect(escapeCell("plain")).toBe("plain");
  });
});
