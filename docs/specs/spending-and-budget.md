# Spec: Spending and budget
Status: built
Size: small

Written after the code (checklist 9.6). Test paths are relative to the repo root.

## Goal
Editors see what AI use costs and can cap it per month.

## Acceptance criteria
1. Editors set a monthly budget in USD (calendar month, UTC), a warning level, and optionally a hard limit.
   Test: none.
2. With a hard limit used up, an AI run stops before any model call.
   Tests: `supabase/functions/ai/index.test.ts`, `supabase/functions/research/index.test.ts`
3. A cost estimate asks no model, takes no lock, writes nothing, and says where the month stands against the budget.
   Tests: same files.
4. Cost text: an unknown cost reads as unknown, a cost under one cent is shown as less than a cent, one cent and above in dollars with two decimals.
   Test: `web/src/lib/format.test.ts`
5. "Show costs" is saved on the person's profile and restored when the save fails. It is forgotten on sign-out.
   Test: `web/src/lib/showCosts.test.ts`
6. The Write page shows a notice once spending passes the warning level.
   Test: none.
7. Runs on a model with no known price are recorded with tokens only and do not count towards the budget.
   Test: none.

## Out of scope
- Real billing. Costs are Writ's estimates from token counts.
