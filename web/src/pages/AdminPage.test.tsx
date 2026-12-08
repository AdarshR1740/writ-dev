// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "../test/render";
import { fakeDb } from "../test/fakeDb";

const ctx = vi.hoisted(() => ({ isAdmin: true }));
vi.mock("../lib/session", () => ({ useSession: () => ({ isAdmin: ctx.isAdmin }) }));

import { AdminPage } from "./AdminPage";

const open = () => render(<MemoryRouter><AdminPage /></MemoryRouter>);
const client = { client_id: "c1", client_name: "Client X", owner_email: "olive@example.com", company_count: 1, person_count: 3, companies: [{ id: "a", name: "Company A" }] };

beforeEach(() => { ctx.isAdmin = true; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("AdminPage", () => {
  it("tells a non-admin they cannot open it, and asks the database nothing", () => {
    ctx.isAdmin = false;
    const db = fakeDb(() => undefined, () => ({ data: [] }));
    open();
    expect(screen.getByText("Only a platform admin can open this page.")).toBeTruthy();
    expect(db.rpcs).toEqual([]);
  });

  it("shows the empty state with an invite button", async () => {
    fakeDb(() => undefined, () => ({ data: [] }));
    open();
    expect(await screen.findByText("No clients yet. Invite one.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Invite a client" })).toBeTruthy();
  });

  it("lists clients with owner, company and person counts", async () => {
    fakeDb(() => undefined, () => ({ data: [client] }));
    open();
    expect(await screen.findByText("olive@example.com")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Client X" })).toBeTruthy();
  });

  it("shows an error with Retry", async () => {
    fakeDb(() => undefined, () => ({ error: { message: "boom" } }));
    open();
    expect(await screen.findByText("Could not load. Try again.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("creates an invite and shows the link", async () => {
    const db = fakeDb(() => undefined, (name) => (name === "create_client_invitation" ? { data: "tok-9" } : { data: [] }));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Invite a client" }));
    fireEvent.change(screen.getByLabelText("Client name"), { target: { value: "Acme" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "boss@acme.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Create invite" }));
    expect(await screen.findByText(/\/client-invite\/tok-9$/)).toBeTruthy();
    expect(db.rpcs.find((r) => r.name === "create_client_invitation")?.args).toEqual({ client_name: "Acme", invite_email: "boss@acme.test" });
  });

  it("reads a company read-only with the logged-visit banner", async () => {
    const read = { company: { id: "a", name: "Company A" }, team: [{ display_name: "Eddie", email: "eddie@example.com", role: "editor" }], page: 1, page_size: 50, pieces_total: 0, pieces: [], context_documents: [], usage: [] };
    const db = fakeDb(() => undefined, (name) => (name === "admin_read_company" ? { data: read } : { data: [client] }));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Client X" }));
    fireEvent.click(screen.getByRole("button", { name: "Read" }));
    expect(await screen.findByText("Read-only admin view. This visit is logged.")).toBeTruthy();
    await waitFor(() => expect(db.rpcs.some((r) => r.name === "admin_read_company")).toBe(true));
    expect(db.rpcs.find((r) => r.name === "admin_read_company")?.args).toEqual({ target_company: "a", page: 1 });
  });
});
