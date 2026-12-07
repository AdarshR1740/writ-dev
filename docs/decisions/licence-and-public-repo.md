# Licence: public repository, all rights reserved

Decided Dec 2026 (checklist 9.11). Corrected Dec 2026: the first version of this note said the repository was private. It is public.

## Decision
The repository is public, and has a `LICENSE` file that reserves all rights. No open source licence is offered.
Public means anyone can read the code. It does not mean anyone may reuse it.

## Why
- The repository is kept public to use GitHub's free features: rulesets are enforced (private repos on GitHub Free do not enforce them) and Actions minutes are not limited.
- Only the owner uses Writ today. An open licence would give away rights for no gain.
- A file that says so is clearer than silence.

## What public means for safety
- Everything ever committed can be read by anyone, including old commits. Never commit a key, a password or a `.env` file.
- Checked Dec 2026: a scan of all 219 commits for common key formats, private keys, tokens, passwords and `.env` files found nothing. The scan matches known patterns only, and it does not replace a dedicated scanner.
- Known public values, none of them secret: the hosted Supabase project address, the public host name, the development login in `supabase/seed.sql` (local use only; never run it on a hosted project), and `.env.example` placeholders.
- Row-level security, not obscurity, protects the data.
- Recommended: turn on GitHub secret scanning and push protection (free for public repos). Its current status is not recorded here.

## Package licences (production packages in the lockfiles, checked Dec 2026)
- `web`: MIT (105), BSD-2/3-Clause (7), ISC, Apache-2.0, 0BSD, and three with a note:
  - `jszip`: "MIT OR GPL-3.0-or-later". We use it under MIT.
  - `pako`: "MIT AND Zlib". Both are permissive.
  - `duck`: "BSD". Permissive.
- `mcp-server`: MIT, ISC, BSD-2/3-Clause, 0BSD. Nothing unusual.
- No copyleft-only package is in production use. Re-check when adding a package (see `package-approvals.md`).
- Checked from `package-lock.json` only. Dev packages were not checked.
