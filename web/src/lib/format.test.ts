import { afterEach, describe, expect, it, vi } from "vitest";
import { formatCost, formatDate, plural } from "./format";

describe("formatCost", () => {
  it("says the cost is unknown for null and undefined", () => {
    expect(formatCost(null)).toBe("cost unknown for this model");
    expect(formatCost(undefined)).toBe("cost unknown for this model");
  });
  it("shows a cost under one cent as 'under 1¢', including zero", () => {
    expect(formatCost(0)).toBe("under 1¢");
    expect(formatCost(0.0099)).toBe("under 1¢");
  });
  it("shows one cent and above in dollars with two decimals", () => {
    expect(formatCost(0.01)).toBe("about $0.01");
    expect(formatCost(1.236)).toBe("about $1.24");
  });
});

describe("plural", () => {
  it("uses the singular for exactly one", () => {
    expect(plural(1, "piece")).toBe("1 piece");
  });
  it("uses the plural for zero and many", () => {
    expect(plural(0, "piece")).toBe("0 pieces");
    expect(plural(2, "piece")).toBe("2 pieces");
  });
  it("takes an irregular plural", () => {
    expect(plural(3, "category", "categories")).toBe("3 categories");
  });
});

describe("formatDate", () => {
  afterEach(() => vi.restoreAllMocks());
  it("writes day, short month and year", () => {
    // Midday UTC, so the day is the same in every time zone.
    expect(formatDate("2026-03-05T12:00:00Z")).toMatch(/5/);
    expect(formatDate("2026-03-05T12:00:00Z")).toMatch(/2026/);
  });
});
