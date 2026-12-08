// @vitest-environment jsdom
import { cleanup, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "../test/render";
import { fakeDb } from "../test/fakeDb";

const ctx = vi.hoisted(() => ({ clientRole: "owner" as "owner" | "member", companies: [] as { id: string; name: string; role: string }[] }));
vi.mock("../lib/session", () => ({
  useSession: () => ({ companies: ctx.companies, clientRole: ctx.clientRole, selectCompany: () => {} }),
}));

import { ClientPage } from "./ClientPage";

const open = () => render(<MemoryRouter><ClientPage /></MemoryRouter>);

beforeEach(() => { ctx.clientRole = "owner"; ctx.companies = []; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("ClientPage", () => {
  it("offers the first company when there is none", async () => {
    fakeDb(() => undefined, () => ({ data: [] }));
    open();
    expect(screen.getByText("Add your first company to start.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add a company" })).toBeTruthy();
    expect(await screen.findByText("No admin visits.")).toBeTruthy();
  });

  it("lists the companies and shows admin visits as Writ staff", async () => {
    ctx.companies = [{ id: "a", name: "Company A", role: "owner" }];
    fakeDb(() => undefined, () => ({ data: [{ created_at: "2026-12-01T10:00:00Z", company_id: "a", company_name: "Company A", action: "read_company", visitor: "Writ staff" }] }));
    open();
    expect(screen.getByText("Company A")).toBeTruthy();
    expect(await screen.findByText("Writ staff")).toBeTruthy();
    expect(screen.getByText("Read a company")).toBeTruthy();
  });

  it("does not show the access log to a person who is not the client owner", () => {
    ctx.clientRole = "member";
    ctx.companies = [{ id: "a", name: "Company A", role: "editor" }];
    const db = fakeDb(() => undefined, () => ({ data: [] }));
    open();
    expect(screen.queryByText("Admin access log")).toBeNull();
    expect(db.rpcs).toEqual([]);
  });

  it("shows an error with Retry when the log cannot load", async () => {
    fakeDb(() => undefined, () => ({ error: { message: "boom" } }));
    open();
    expect(await screen.findByText("Could not load. Try again.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });
});
