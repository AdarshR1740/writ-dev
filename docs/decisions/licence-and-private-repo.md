# Licence: private repository, all rights reserved

Decided Dec 2026 (checklist 9.11).

## Decision
The repository is private and has a `LICENSE` file that reserves all rights. No open source licence is offered.

## Why
- Only the owner uses Writ today. An open licence would give away rights for no gain.
- A file that says so is clearer than silence.

## Package licences (production packages in the lockfiles, checked Dec 2026)
- `web`: MIT (105), BSD-2/3-Clause (7), ISC, Apache-2.0, 0BSD, and three with a note:
  - `jszip`: "MIT OR GPL-3.0-or-later". We use it under MIT.
  - `pako`: "MIT AND Zlib". Both are permissive.
  - `duck`: "BSD". Permissive.
- `mcp-server`: MIT, ISC, BSD-2/3-Clause, 0BSD. Nothing unusual.
- No copyleft-only package is in production use. Re-check when adding a package (see `package-approvals.md`).
- Checked from `package-lock.json` only. Dev packages were not checked.
