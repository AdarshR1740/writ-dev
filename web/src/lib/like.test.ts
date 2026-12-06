import { describe, expect, it } from "vitest";
import { escapeLike } from "./like";

describe("escapeLike", () => {
  it("escapes the percent and underscore wildcards", () => {
    expect(escapeLike("50%")).toBe("50\\%");
    expect(escapeLike("a_b")).toBe("a\\_b");
  });
  it("escapes the backslash itself, first and only once", () => {
    expect(escapeLike("a\\b")).toBe("a\\\\b");
    expect(escapeLike("\\%")).toBe("\\\\\\%");
  });
  it("leaves other text alone", () => {
    expect(escapeLike("plain text")).toBe("plain text");
    expect(escapeLike("")).toBe("");
  });
});
