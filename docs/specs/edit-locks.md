# Spec: Edit locks
Status: built
Size: small

Written after the code (checklist 9.6). Test paths are relative to the repo root.

## Goal
Two people, tabs or clients do not edit the same part of a piece at the same time and lose each other's work.

## Acceptance criteria
1. A free lock is taken. A held lock is refused to someone else, and the refusal names who holds it.
   Test: `supabase/tests/database/02_edit_locks.test.sql`
2. A change to the outline is refused while someone else holds the lock. Another part (the scope) is not blocked. The holding tab can change it. Another tab of the same person is refused too.
   Test: same file.
3. After the holder lets go, someone else can take it. A lock past its lease does not block.
   Test: same file.
4. A take-over replaces a live holder, and the previous holder is then kept out.
   Test: same file.
5. A section lock stops others changing that section's text. Other sections stay free.
   Test: same file.
6. A person outside the company cannot take a lock. An unknown kind of lock is refused. The lock function cannot be called from a browser.
   Test: same file.
7. The app names who is editing and since when. A database without the lock functions counts as unlocked.
   Test: `web/src/lib/locks.test.ts`
8. A one-off write takes the lock, runs the write and lets go with its token. It lets go when the write fails. Overlapping short locks take it once.
   Test: `web/src/lib/withShortLock.test.ts`
9. Each tab has its own client ID, kept across a reload.
   Test: `web/src/lib/clientId.test.ts`
10. An AI task takes the locks it needs. A task that writes is refused before any model call when someone else is editing. If the lock is taken over while the model runs, nothing is saved.
    Tests: `supabase/functions/_shared/call-locks.test.ts`, `supabase/functions/ai/index.test.ts`

## Out of scope
- Merging two people's edits. The second writer sees a conflict.
