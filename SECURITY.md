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

- **DNS rebinding.** Fetches of addresses people type (URL sources, local-model addresses, WordPress sites) look the name up once, refuse any private answer, and connect to the checked address (`_shared/pinned-fetch.ts`). The https certificate is still checked against the real host name. If the runtime cannot make raw connections, these fetches fail closed. Setting `PINNED_FETCH=off` is an explicit opt-in to the plain `fetch` with a second check after the answer (weaker: it lowers the risk but does not remove it). Calls to the AI providers' own fixed addresses are not covered, because people do not choose those addresses.
- **Rate limits live in memory.** They reset when the MCP service restarts. That is enough for one server.
- **CSP is report-only.** Nothing is blocked yet.
- **Key rotation is manual.** See the steps below.

## Turning the Content-Security-Policy on

1. Open the app on the live site with the browser console open.
2. Visit every page and run an import, an export and an AI task.
3. If the console shows "Content-Security-Policy-Report-Only" violations, add the missing source to the policy in `deploy/writ.caddy`, or fix the page.
4. When the console stays quiet, rename the header from `Content-Security-Policy-Report-Only` to `Content-Security-Policy` and reload Caddy.

## Rotating the encryption key

Stored secrets record which key made them (`key_version`). Version 1 is `KEY_ENCRYPTION_SECRET`. Version *n* (2 or more) is `KEY_ENCRYPTION_SECRET_V<n>`.
Do these steps in this order. Keep the old key until step 6, so a mistake can be undone.

1. Apply the migration `20261208000000_secret_key_version.sql` **before** you deploy the new functions. The functions read the new column.
2. Make a new key: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
3. Set it as the next version, and keep the old one: `supabase secrets set KEY_ENCRYPTION_SECRET_V2=<new key>`.
4. Tell the functions to use it for new secrets: `supabase secrets set KEY_ENCRYPTION_VERSION=2`.
5. Move the existing secrets. First a dry run, then the real run (set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and both key variables in your shell):
   `node scripts/reencrypt-keys.mjs --to 2`, then `node scripts/reencrypt-keys.mjs --to 2 --apply`.
   The script prints counts only. It never prints a key or a secret.
6. Check that AI settings still list a working key and that a WordPress draft still publishes. Then remove the old key: `supabase secrets unset KEY_ENCRYPTION_SECRET`.

Test the script's crypto any time, with throwaway keys and no database: `node scripts/reencrypt-keys.mjs --self-test`.
