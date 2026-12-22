import { describe, expect, it } from "vitest";
import { isTrustedRedirect } from "./oauthConsent";

describe("isTrustedRedirect", () => {
  it("accepts Claude's callback addresses", () => {
    expect(isTrustedRedirect("https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(isTrustedRedirect("https://claude.com/api/mcp/auth_callback")).toBe(true);
  });
  it("accepts Google Antigravity's callback addresses, each with its own path", () => {
    expect(isTrustedRedirect("https://antigravity.google/oauth-callback")).toBe(true);
    expect(isTrustedRedirect("https://antigravity.google.com/oauth/callback")).toBe(true);
    for (const u of [
      "https://antigravity.google/oauth/callback", "https://antigravity.google.com/oauth-callback", "http://antigravity.google/oauth-callback",
      "https://antigravity.google.evil.com/oauth-callback", "https://google.com/oauth/callback", "https://antigravity.google/api/mcp/auth_callback",
    ]) expect(isTrustedRedirect(u), u).toBe(false);
  });
  it("refuses look-alikes and other places", () => {
    for (const u of [
      "http://claude.ai/api/mcp/auth_callback", "https://claude.ai.evil.com/api/mcp/auth_callback", "https://evil.com/claude.ai/api/mcp/auth_callback",
      "https://claude.ai@evil.com/api/mcp/auth_callback", "https://claude.ai:8443/api/mcp/auth_callback", "https://claude.ai/other", "http://localhost:6274/callback", "not a url", "",
    ]) expect(isTrustedRedirect(u), u).toBe(false);
  });
});
