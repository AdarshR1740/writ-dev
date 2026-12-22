# Spec: Name the connected AI app
Status: draft
Size: small

## Goal
A writer can see which AI app is editing or last changed a step: Claude, Antigravity or another one.

## Problem
The database labelled every AI connection "Claude (for <name>)". Antigravity can now connect too, so the label can be wrong.

## Scope
1. Edit locks and step versions use the name of the OAuth app the sign-in token was issued to.
2. The name is the one an admin gave the app in Supabase (Authentication, OAuth Apps). Renaming it there changes new labels.
3. A connection recognises its own changes by its connection id, not by the label.

Not in scope: the AI model an app runs (Writ cannot see it), old labels, and the "Writ in Claude" help page.

## Acceptance criteria
1. A lock or change made with a token from the app "Antigravity" is labelled "Antigravity (for <name>)".
   Test: `supabase/tests/database/16_name_ai_apps.test.sql`
2. A token with no app, or with an unknown, deleted or self-registered app, gives "AI assistant (for <name>)". The save still works.
   Test: `supabase/tests/database/16_name_ai_apps.test.sql`
3. A person's own change shows only their name, and no connection id is stored.
   Test: `supabase/tests/database/16_name_ai_apps.test.sql`
4. A signed-in user cannot call the function that reads app names.
   Test: `supabase/tests/database/16_name_ai_apps.test.sql`
5. When an outline save also moves a section on, that connection can still save the section. If a person or another AI connection changed the section, the save is refused.
   Test: `mcp-server/src/levels.test.ts`

## Data
One new column, `step_versions.changed_by_client`. It holds the AI connection's id. It is empty for a person.

## Release
Run the migration before the new connector starts. `deploy.sh` does this in that order. Do not use `WRIT_SKIP_MIGRATE=1`: without the new column the connector refuses to save.

Between the two steps, the old connector knows its own changes only by the label "Claude". Another app may be told to read a section again after it saves an outline. Nothing is lost.
