# Spec: Workflow recipes per format
Status: built
Size: small

Written after the code (checklist 9.6). Test paths are relative to the repo root.

## Goal
Each format has a recipe that switches steps, and the parts inside them, on or off. A piece keeps the recipe it started with.

## Acceptance criteria
1. Every preset passes its own dependency rules, and every template in the picker has its own preset.
   Test: `web/src/lib/recipes.test.ts`
2. The base preset matches the database default.
   Test: same file.
3. Dependencies are enforced. A setting that breaks a dependency cannot be saved, and the editor says why.
   Test: same file (rule); the screen message: none.
4. Stages a recipe switches off are skipped. Research is never skipped.
   Tests: `web/src/lib/recipes.test.ts`, `supabase/tests/database/03_stages_contract_signoff.test.sql`
5. An older saved recipe gets its gaps filled from the base preset.
   Test: `web/src/lib/recipes.test.ts`
6. Only the Instagram caption preset turns on image prompts.
   Test: same file.
7. A piece keeps the recipe it started with.
   Test: none.
8. Only editors change recipes.
   Test: none.

The outline setting `beats` came later: see [post-beats](post-beats.md).

## Out of scope
- New templates are added by a new preset and a new migration.
