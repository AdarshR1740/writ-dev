import { describe, expect, it } from "vitest";
import { isEditorRole } from "./roles";

describe("isEditorRole", () => {
  it("lets editors and owners do editor actions", () => {
    expect(isEditorRole("editor")).toBe(true);
    expect(isEditorRole("owner")).toBe(true);
  });
  it("keeps members out", () => {
    expect(isEditorRole("member")).toBe(false);
    expect(isEditorRole(undefined)).toBe(false);
  });
});
