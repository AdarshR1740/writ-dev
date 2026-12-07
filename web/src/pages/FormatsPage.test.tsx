// @vitest-environment jsdom
import { cleanup, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { render } from "../test/render";
import { fakeDb } from "../test/fakeDb";

const ctx = vi.hoisted(() => ({ role: "editor" as "editor" | "member", formats: [] as { id: string; name: string; filled: boolean; pending: boolean }[] }));
vi.mock("../lib/session", () => ({
  useCompany: () => ({ id: "c1", name: "Acme", role: ctx.role }),
  useSession: () => ({ session: { user: { id: "u1" } }, refreshCompanies: async () => {} }),
}));
vi.mock("../components/Layout", () => ({
  useSetupStatus: () => ({ status: { formats: ctx.formats }, refresh: () => {} }),
}));
vi.mock("../components/StepNav", () => ({ StepNav: () => null }));

import { FormatsPage } from "./FormatsPage";

beforeEach(() => { ctx.role = "editor"; ctx.formats = []; fakeDb(() => ({ data: [] })); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("FormatsPage adding", () => {
  it("shows Add formats to an editor", () => {
    render(<MemoryRouter><FormatsPage /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "Add formats" })).toBeTruthy();
  });

  it("shows no Add formats to a member, and says who can add", () => {
    ctx.role = "member";
    render(<MemoryRouter><FormatsPage /></MemoryRouter>);
    expect(screen.queryByRole("button", { name: "Add formats" })).toBeNull();
    expect(screen.getByText("Only an editor can add formats. Ask one to add the format you need.")).toBeTruthy();
  });

  it("shows no Add formats to a member when formats already exist", () => {
    ctx.role = "member";
    ctx.formats = [{ id: "f1", name: "Blog", filled: true, pending: false }];
    render(<MemoryRouter><FormatsPage /></MemoryRouter>);
    expect(screen.queryByRole("button", { name: "Add formats" })).toBeNull();
  });
});
