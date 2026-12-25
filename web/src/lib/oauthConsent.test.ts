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
  it("accepts Claude Code's local callback on the dev server only", () => {
    expect(isTrustedRedirect("http://localhost:3118/callback", true)).toBe(true);
    expect(isTrustedRedirect("http://localhost:3118/callback", false)).toBe(false);
    for (const u of [
      "http://localhost:3119/callback", "http://localhost/callback", "https://localhost:3118/callback", "http://localhost:3118/other",
      "http://localhost:3118/callback?next=1", "http://127.0.0.1:3118/callback", "http://localhost:3118@evil.com/callback", "http://localhost.evil.com:3118/callback",
    ]) expect(isTrustedRedirect(u, true), u).toBe(false);
  });
  it("refuses look-alikes and other places", () => {
    for (const u of [
      "http://claude.ai/api/mcp/auth_callback", "https://claude.ai.evil.com/api/mcp/auth_callback", "https://evil.com/claude.ai/api/mcp/auth_callback",
      "https://claude.ai@evil.com/api/mcp/auth_callback", "https://claude.ai:8443/api/mcp/auth_callback", "https://claude.ai/other", "http://localhost:6274/callback", "not a url", "",
    ]) expect(isTrustedRedirect(u), u).toBe(false);
  });
});
