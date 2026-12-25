// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const ctx = vi.hoisted(() => ({ redirect: "" }));
vi.mock("../lib/supabase", () => ({
  errorMessage: (e: unknown) => String(e),
  supabase: { auth: { oauth: {
    getAuthorizationDetails: async () => ({ data: { client: { name: "ChatGPT" }, user: { email: "priya@example.com" }, redirect_uri: ctx.redirect }, error: null }),
  } } },
}));
import { OAuthConsentPage } from "./OAuthConsentPage";

const show = (redirect: string) => {
  ctx.redirect = redirect;
  render(<MemoryRouter initialEntries={["/oauth/consent?authorization_id=1"]}><OAuthConsentPage /></MemoryRouter>);
};
afterEach(cleanup);

describe("OAuthConsentPage", () => {
  it("says what an app can do, sign-off and WordPress included, before the writer allows it", async () => {
    show("https://chatgpt.com/connector/oauth/abc123");
    const text = (await screen.findByText(/It could read your companies' pieces/)).textContent!.replace(/\s+/g, " ");
    expect(text).toContain("sign a piece off in your name");
    expect(text).toContain("send a finished piece to your WordPress site as a draft");
    expect(text).toContain("It is told to ask you first.");
    expect(screen.getByRole("button", { name: "Allow" })).toBeTruthy();
  });

  it("does not offer Allow for an address that Writ does not know", async () => {
    show("https://chatgpt.com.evil.com/connector/oauth/abc123");
    expect(await screen.findByText(/Writ does not know this address/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
  });
});
