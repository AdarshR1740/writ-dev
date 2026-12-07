# Spec: Analysis and outline
Status: built
Size: small

Written after the code (checklist 9.6). Test paths are relative to the repo root.

## Goal
After research, the piece gets an analysis of gaps, then an outline where each section is tied to the scope expectations it owes.

## Acceptance criteria
1. The Outline step shows the analysis first when there is no outline. It shows an existing outline even if the analysis was never finished. The writer can open the analysis over an existing outline and go back.
   Test: `web/src/lib/stepViews.test.ts`
2. Fixing a gap rejects an item once and never settles the gap itself. It keeps at least one scope point, adds no more than the point limit, and a gap search needs the writer.
   Test: `supabase/functions/ai/writing/analysis.test.ts`
3. The outline names scope points that no section covers.
   Test: `web/src/components/OutlineStep.test.tsx`
4. An edited heading autosaves after 1.2 seconds through `save_outline`. It does not overwrite an outline someone else saved, and does not save while someone else holds the outline.
   Test: same file.
5. Confirming moves on. If confirming fails, the page stays and shows the error. A confirmed outline is read-only and can be reopened while writing.
   Test: same file.
6. Sub-headings (level 3) nest under their main heading. The first row is always a main heading. A sub-heading owes no expectations. Moving a main heading moves its sub-headings with it.
   Tests: `supabase/functions/_shared/outline.test.ts`, `web/src/lib/outlineRows.test.ts`, `web/src/lib/outlineChanges.test.ts`
7. AI outline changes never remove a section, read only the first 12 changes, and do not change the rows they were given.
   Test: `supabase/functions/_shared/outline.test.ts`
8. A kept section keeps its content plan. Stopping the AI while it plans changes nothing, or keeps the saved sections and says so.
   Tests: `web/src/lib/outlineBuild.test.ts`, `web/src/lib/outlineBuild.stop.test.ts`
9. Through Claude, the outline maps scope point numbers to the scope, refuses a bad number, too many or no sections, and confirms only while the outline is open.
   Test: `mcp-server/src/writ.test.ts` (saveOutline and confirmOutline); `mcp-server/src/levels.test.ts`
10. A piece in an odd state is flagged (for example writing without a confirmed outline).
    Test: `web/src/lib/stepViews.test.ts`

## Out of scope
- Section research and writing (see section-writing).
