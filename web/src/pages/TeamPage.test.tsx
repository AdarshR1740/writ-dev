// @vitest-environment jsdom
import { cleanup, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "../test/render";
import { fakeDb } from "../test/fakeDb";

const ctx = vi.hoisted(() => ({ role: "editor" as "editor" | "member" }));
vi.mock("../lib/session", () => ({
  useCompany: () => ({ id: "c1", name: "Acme", role: ctx.role }),
  useSession: () => ({ session: { user: { id: "u1" } }, refreshCompanies: async () => {} }),
}));

import { TeamPage } from "./TeamPage";

const members = [
  { user_id: "u1", role: ctx.role, profiles: { email: "me@example.com", display_name: "Me" } },
  { user_id: "u2", role: "editor", profiles: { email: "other@example.com", display_name: "Other" } },
];

function setup() {
  fakeDb((q) => {
    if (q.table === "memberships") return { data: members };
    if (q.table === "invitations") return { data: [] };
    return { data: {} };
  });
}

beforeEach(() => { ctx.role = "editor"; });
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
