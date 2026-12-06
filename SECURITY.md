# Security

## Report a problem

Use GitHub's private reporting: open the repository's **Security** tab and choose **Report a vulnerability**.
Do not open a public issue for a security problem. Please include what you did, what happened, and what you expected.
This is a small project run by one person. Expect a first answer within about a week.

## What is protected, and how

| Area | What we do |
|---|---|
| Data access | Every table has row-level security. Members see only their company's rows. |
| Edge functions | Each call needs a signed-in user and a company membership (`requireUser`, `requireRole`). The company id must be a UUID. |
| Secrets | AI provider keys and WordPress application passwords are encrypted before they are stored. They are never sent back to the browser. |
| Fetching web pages | `fetchPage` refuses private, loopback, link-local, multicast and IPv6 transition addresses (including IPv4-mapped, NAT64 and 6to4 forms). It checks the address before the request and again after it. Redirects are not followed. |
| Browser access | Edge functions allow only the app's own origins (`ALLOWED_ORIGINS`, default `https://writ-v1.duckdns.org` and `localhost:5173`). |
| Hosted MCP server | Sign-in is through Supabase OAuth. Only approved OAuth apps are accepted. Each user is limited to 60 requests a minute and each address to 120 a minute (`WRIT_RATE_LIMIT_USER`, `WRIT_RATE_LIMIT_IP`). |
| Logs | One JSON line per event. A log line holds an event name, ids, and a short error code and message. It never holds writing, emails or tokens. |
| Web server | Caddy sends HSTS, `nosniff`, frame and referrer headers. The Content-Security-Policy is **report-only** for now. |
| Dependencies | Dependabot (weekly), `npm audit` in CI, CodeQL, secret scanning with push protection. |

## Known limits

- **DNS rebinding.** Deno's `fetch` cannot be pinned to the address we checked. A hostile DNS server could answer differently between the check and the connection. We check twice and drop the page if the second answer is private. This lowers the risk but does not remove it.
- **Rate limits live in memory.** They reset when the MCP service restarts. That is enough for one server.
- **CSP is report-only.** Nothing is blocked yet.
- **Key rotation is manual.** See the runbook for the steps once item 3.10 is merged.

## Turning the Content-Security-Policy on

1. Open the app on the live site with the browser console open.
2. Visit every page and run an import, an export and an AI task.
3. If the console shows "Content-Security-Policy-Report-Only" violations, add the missing source to the policy in `deploy/writ.caddy`, or fix the page.
4. When the console stays quiet, rename the header from `Content-Security-Policy-Report-Only` to `Content-Security-Policy` and reload Caddy.
