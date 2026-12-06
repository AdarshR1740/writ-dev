import { describe, expect, it } from "vitest";
import { isDeleting, markDeleting, unmarkDeleting } from "./deleting";

describe("deleting", () => {
  it("knows which pieces are being deleted and forgets them when told", () => {
    expect(isDeleting("p1")).toBe(false);
    markDeleting("p1");
    expect(isDeleting("p1")).toBe(true);
    expect(isDeleting("p2")).toBe(false);
    unmarkDeleting("p1");
    expect(isDeleting("p1")).toBe(false);
  });
});
