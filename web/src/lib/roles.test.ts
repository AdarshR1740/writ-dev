import { describe, expect, it } from "vitest";
import { canAddCompany, isEditorRole } from "./roles";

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

describe("canAddCompany", () => {
  it("lets the client owner add a company even with none", () => {
    expect(canAddCompany("c1", "owner", [])).toBe(true);
  });
  it("lets an editor or company owner add one", () => {
    expect(canAddCompany("c1", "member", [{ role: "editor" }])).toBe(true);
    expect(canAddCompany("c1", "member", [{ role: "owner" }])).toBe(true);
  });
  it("keeps members and people with no client out", () => {
    expect(canAddCompany("c1", "member", [{ role: "member" }])).toBe(false);
    expect(canAddCompany(null, null, [{ role: "editor" }])).toBe(false);
  });
});
