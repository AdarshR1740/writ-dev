// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "../test/render";
import { supabase } from "../lib/supabase";
import { NeedsInvitationPage } from "./NeedsInvitationPage";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("NeedsInvitationPage", () => {
  it("shows only the invitation message and a Sign out button", () => {
    render(<NeedsInvitationPage />);
    expect(screen.getByText("You need an invitation to use Writ. Ask your team's owner or Writ for a link.")).toBeTruthy();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Sign out"]);
  });

  it("signs out", () => {
    const out = vi.spyOn(supabase.auth, "signOut").mockResolvedValue({ error: null });
    render(<NeedsInvitationPage />);
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(out).toHaveBeenCalled();
  });
});
