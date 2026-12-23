import { describe, expect, it } from "vitest";
import { headingRule } from "./headingRule";

describe("headingRule", () => {
  it("puts the piece's title above a one-section format, with H2 to H5 inside", () => {
    expect(headingRule("off", 2)).toEqual({ title: "H1", inside: [2, 3, 4, 5] });
  });
  it("allows no headings in a post planned in beats", () => {
    expect(headingRule("beats", 2)).toEqual({ title: "H1", inside: [] });
  });
  it("starts one level below the section's own heading in a piece with an outline", () => {
    expect(headingRule("free", 2)).toEqual({ title: "H2", inside: [3, 4, 5] });
    expect(headingRule("fixed", null)).toEqual({ title: "H2", inside: [3, 4, 5] });
    expect(headingRule("free", 3)).toEqual({ title: "H3", inside: [4, 5] });
  });
});
