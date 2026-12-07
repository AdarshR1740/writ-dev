# Production only, no staging yet

Decided 7 Dec 2026 (checklist 0.7, 7.6).

## Decision
Writ runs in production only. There is no second Supabase project and no second path on the VM.

## Why
- The only user today is the owner. A broken release harms no one else.
- A second Supabase project and a second VM path add cost, memory use (the VM is shared with jobdeck) and upkeep.
- The release flow already limits the risk: tests and build must pass before the switch, a health check follows, and a failed check rolls back to the last release (`deploy/deploy.sh`). Migrations take a safety copy first.

## What is not covered
A migration that is wrong cannot be rolled back by the scripts. Staging would catch it first.

## When this ends
Set up staging before the first outside user signs in. Then add the staging step to the release flow (checklist 7.6).
