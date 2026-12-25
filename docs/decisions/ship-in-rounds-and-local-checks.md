# Ship in rounds, and run the CI jobs locally first

Decided 24 Dec 2026.

## Decision
- A round of related work is one branch, with one commit per finished page or fix. It is pushed, merged and deployed once, when the user says the round is ready.
- Before that, `./scripts/check.sh` runs all the CI jobs on this computer, and the user looks at the finished pages at their own screen width. Problems found then are fixed as commits on the same branch.
- Do not merge into local `main`. `main` changes only through a pull request, and `deploy/deploy.sh` stops when the local `main` differs from GitHub's.
- The GitHub checks stay the last gate before a merge.
- A database migration or an urgent fix can still ship alone.

## Why
On 23 Dec 2026 one redesign needed three pull requests (67, 68, 69), because it was merged after one page and before anyone saw it on a wide screen:
- CI failed on a missing link underline. The browser tests had not been run locally.
- The pages looked uneven on a wide screen. They had been checked only at 1280 px and 320 px.
- A timing bug passed on GitHub, then failed the test run on the server, which stopped the deploy.

## How the script works
- It uses its own temporary Supabase project (`writ-check`, ports 553xx), new for each run and removed after it. The local `writ-dev` database is never used.
- The browser tests run before the database tests. The database tests change the schema, so the API reconnects, and with Podman that can take about half a minute. Browser tests started in that time fail.
- It removes its containers by project label, because `supabase stop` (2.122.1) cannot list containers with Podman 4.9.

## What is not covered
- CodeQL runs only on GitHub.
- The script does not run `npm ci`. Run it yourself after a lockfile change.
- A timing bug can pass on one computer and fail on another.
- Tested only on Linux with Podman. Not tested with Docker or on Windows.
