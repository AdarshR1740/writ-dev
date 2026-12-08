// @vitest-environment jsdom
import { cleanup, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "../test/render";
import { fakeDb } from "../test/fakeDb";

const refresh = vi.hoisted(() => ({ client: vi.fn(async () => {}), companies: vi.fn(async () => []) }));
vi.mock("../lib/session", () => ({
  useSession: () => ({ session: { user: { id: "u1", email: "pat@example.com" } }, refreshClient: refresh.client, refreshCompanies: refresh.companies }),
}));

import { ClientInvitePage } from "./ClientInvitePage";

function open() {
  return render(
    <MemoryRouter initialEntries={["/client-invite/tok-1"]}>
      <Routes>
        <Route path="/client-invite/:token" element={<ClientInvitePage />} />
        <Route path="/client" element={<p>Client page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("ClientInvitePage", () => {
  it("accepts the invite and goes to the client page", async () => {
    const db = fakeDb(() => undefined, () => ({ data: "client-1" }));
    open();
    expect(screen.getByText("Checking your invitation...")).toBeTruthy();
    expect(await screen.findByText("Client page")).toBeTruthy();
    expect(db.rpcs).toEqual([{ name: "accept_client_invitation", args: { invite_token: "tok-1" } }]);
    expect(refresh.client).toHaveBeenCalled();
  });

  it("shows the database message and a Sign out button when it fails", async () => {
    fakeDb(() => undefined, () => ({ error: { message: "This invitation has expired." } }));
    open();
    expect(await screen.findByText("This invitation has expired.")).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy());
  });
});
