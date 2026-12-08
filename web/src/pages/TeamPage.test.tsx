// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "../test/render";
import { fakeDb } from "../test/fakeDb";

const ctx = vi.hoisted(() => ({ role: "editor" as "owner" | "editor" | "member", clientRole: null as "owner" | "member" | null }));
vi.mock("../lib/session", () => ({
  useCompany: () => ({ id: "c1", name: "Acme", role: ctx.role }),
  useSession: () => ({ session: { user: { id: "u1" } }, refreshCompanies: async () => {}, clientRole: ctx.clientRole }),
}));

import { TeamPage } from "./TeamPage";

const members = [
  { user_id: "u1", role: ctx.role, profiles: { email: "me@example.com", display_name: "Me" } },
  { user_id: "u2", role: "editor", profiles: { email: "other@example.com", display_name: "Other" } },
];

function setup(list: unknown[] = members, rpc?: (name: string, args: unknown) => { data?: unknown; error?: { message: string } | null } | undefined) {
  return fakeDb((q) => {
    if (q.table === "memberships") return { data: list };
    if (q.table === "invitations") return { data: [] };
    if (q.table === "publishing_targets") return { data: null };
    return { data: {} };
  }, rpc);
}

beforeEach(() => { ctx.role = "editor"; ctx.clientRole = null; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("TeamPage removal", () => {
  it("shows Leave and Remove to an editor", async () => {
    setup();
    render(<TeamPage />);
    expect(await screen.findByRole("button", { name: "Leave" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove" })).toBeTruthy();
  });

  it("shows no Leave or Remove to a member", async () => {
    ctx.role = "member";
    setup();
    render(<TeamPage />);
    await screen.findByText("other@example.com");
    expect(screen.queryByRole("button", { name: "Leave" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
  });
});

const scheduled = [
  { user_id: "u1", role: "owner", profiles: { email: "me@example.com", display_name: "Me", deletion_requested_at: null, erase_after: null } },
  { user_id: "u2", role: "member", profiles: { email: "other@example.com", display_name: "Other", deletion_requested_at: null, erase_after: null } },
  { user_id: "u3", role: "member", profiles: { email: "gone@example.com", display_name: "Gone", deletion_requested_at: "2026-12-01T00:00:00Z", erase_after: "2026-12-31T00:00:00Z" } },
];

describe("TeamPage account deletion", () => {
  beforeEach(() => { ctx.clientRole = "owner"; });

  it("shows the Deletion requests block to the client owner only", async () => {
    ctx.role = "owner";
    setup(scheduled);
    render(<TeamPage />);
    expect(await screen.findByRole("heading", { name: "Deletion requests" })).toBeTruthy();
    expect(screen.getAllByText("Deletion scheduled").length).toBe(1);
    cleanup();
    // A company owner who is not the client owner sees neither, nor do editors or members.
    ctx.clientRole = null;
    for (const role of ["owner", "editor", "member"] as const) {
      ctx.role = role;
      setup(scheduled);
      render(<TeamPage />);
      await screen.findByText("other@example.com");
      expect(screen.queryByRole("heading", { name: "Deletion requests" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Delete account" })).toBeNull();
      cleanup();
    }
  });

  it("labels the client owner and gives no Remove or Delete for that row", async () => {
    ctx.role = "owner";
    setup([
      { user_id: "u1", role: "owner", profiles: { email: "me@example.com", display_name: "Me", client_role: "member" } },
      { user_id: "u2", role: "owner", profiles: { email: "boss@example.com", display_name: "Boss", client_role: "owner" } },
    ]);
    render(<TeamPage />);
    expect(await screen.findByText("Client owner")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Role for boss@example.com" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete account" })).toBeNull();
  });

  it("says when no deletion is scheduled", async () => {
    ctx.role = "owner";
    setup(scheduled.slice(0, 2));
    render(<TeamPage />);
    expect(await screen.findByText("No deletions are scheduled.")).toBeTruthy();
  });

  it("asks before a request, and Cancel in the box changes nothing", async () => {
    ctx.role = "owner";
    const db = setup(scheduled.slice(0, 2));
    render(<TeamPage />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Delete account" }))[0]);
    expect(await screen.findByText("Delete Other?")).toBeTruthy();
    expect(screen.getByText(/They will be locked out now and erased on .+\. You can cancel until then\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByText("Delete Other?")).toBeNull());
    expect(db.rpcs).toEqual([]);
  });

  it("requests the deletion after the owner confirms", async () => {
    ctx.role = "owner";
    const db = setup(scheduled.slice(0, 2), () => ({ data: "2027-01-07T00:00:00Z" }));
    render(<TeamPage />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Delete account" }))[0]);
    await screen.findByText("Delete Other?");
    const buttons = screen.getAllByRole("button", { name: "Delete account" });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(db.rpcs).toEqual([{ name: "request_account_deletion", args: { target: "u2" } }]));
  });

  it("shows the plain failure line and keeps the page when the lock fails", async () => {
    ctx.role = "owner";
    setup(scheduled.slice(0, 2), () => ({ error: { message: "connection reset" } }));
    render(<TeamPage />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Delete account" }))[0]);
    await screen.findByText("Delete Other?");
    const buttons = screen.getAllByRole("button", { name: "Delete account" });
    fireEvent.click(buttons[buttons.length - 1]);
    expect(await screen.findByText("Could not lock the account. Nothing was changed. Try again.")).toBeTruthy();
    expect(screen.getByText("other@example.com")).toBeTruthy();
  });

  it("cancels a scheduled deletion", async () => {
    ctx.role = "owner";
    const db = setup(scheduled);
    render(<TeamPage />);
    const cancel = await screen.findAllByRole("button", { name: "Cancel" });
    fireEvent.click(cancel[0]);
    await waitFor(() => expect(db.rpcs).toEqual([{ name: "cancel_account_deletion", args: { target: "u3" } }]));
  });
});
