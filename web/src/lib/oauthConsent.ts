/**
 * Where an approved connection may send the writer back to. Anyone can try to start a sign-in with an app called "Claude", so the
 * consent page trusts the address the app returns to, never the name it gives itself.
 */
const TRUSTED_CALLBACKS: { host: string; path: string | RegExp }[] = [
  { host: "claude.ai", path: "/api/mcp/auth_callback" },
  { host: "claude.com", path: "/api/mcp/auth_callback" },
  // Google Antigravity: the app, IDE and CLI, then its remote agents (https://antigravity.google/docs/build-mcp-servers/).
  { host: "antigravity.google", path: "/oauth-callback" },
  { host: "antigravity.google.com", path: "/oauth/callback" },
  // ChatGPT: one address for each connection, or a fixed one (https://developers.openai.com/plugins/build/auth).
  { host: "chatgpt.com", path: /^\/connector\/oauth\/[A-Za-z0-9_-]{1,128}$/ },
  { host: "chatgpt.com", path: "/connector_platform_oauth_redirect" },
  // The Gemini app is left out on purpose: its address is shared with other apps (docs/specs/mcp-any-app.md).
];

/**
 * Claude Code signing in to an MCP server on this machine (mcp-server/README.md, "Run it locally"). Trusted only by the dev server:
 * any program on a writer's computer can listen on a localhost port, so the built app must never accept it.
 */
const DEV_CALLBACK = "http://localhost:3118/callback";

export function isTrustedRedirect(uri: string, dev: boolean = import.meta.env.DEV): boolean {
  if (dev && uri === DEV_CALLBACK) return true;
  try {
    const u = new URL(uri);
    return u.protocol === "https:" && !u.username && !u.password && !u.port && TRUSTED_CALLBACKS.some((t) => u.hostname === t.host && (typeof t.path === "string" ? u.pathname === t.path : t.path.test(u.pathname)));
  } catch {
    return false;
  }
}
