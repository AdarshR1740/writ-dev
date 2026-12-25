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
  it("accepts ChatGPT's callback addresses, and nothing else on that site", () => {
    expect(isTrustedRedirect("https://chatgpt.com/connector/oauth/a1B2_c-3")).toBe(true);
    expect(isTrustedRedirect("https://chatgpt.com/connector_platform_oauth_redirect")).toBe(true);
    for (const u of [
      "https://chatgpt.com/connector/oauth/", "https://chatgpt.com/connector/oauth/a/b", "https://chatgpt.com/connector/oauth/../../g/evil", "https://chatgpt.com/connector/oauth/a%2F..%2Fb",
      "https://chatgpt.com/g/connector/oauth/a", "https://chatgpt.com.evil.com/connector/oauth/a", "https://evil.com/connector/oauth/a", "http://chatgpt.com/connector/oauth/a",
      "https://user@chatgpt.com/connector/oauth/a", "https://chatgpt.com:8443/connector/oauth/a", "https://chat.openai.com/connector/oauth/a", `https://chatgpt.com/connector/oauth/${"a".repeat(200)}`,
    ]) expect(isTrustedRedirect(u), u).toBe(false);
  });
  it("does not accept Google's shared address of the Gemini app", () => {
    expect(isTrustedRedirect("https://oauth-redirect.googleusercontent.com/r/any-project")).toBe(false);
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
