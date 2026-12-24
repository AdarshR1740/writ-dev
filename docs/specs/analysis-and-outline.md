# Spec: Analysis and outline
Status: replaced
Size: small

Replaced on 24 Dec 2026 by [outline-redesign](outline-redesign.md). The analysis (also called the benchmark or the gap analysis), its fixes, the content plan editor and the SEO & GEO check of the outline are gone.

These criteria still hold, and the new spec does not repeat them:
1. An edited outline autosaves after 1.2 seconds through `save_outline`. It does not overwrite an outline someone else saved, and does not save while someone else holds the outline.
   Test: `web/src/components/OutlineStep.test.tsx`
2. Sub-headings (level 3) nest under their main heading. The first row is always a main heading. A sub-heading owes no scope points. Moving a main heading moves its sub-headings with it.
   Tests: `supabase/functions/_shared/outline.test.ts`, `web/src/lib/outlineRows.test.ts`
3. A section that is kept keeps its text and its research. It also keeps its saved content plan, unless "Create again" replaces the outline: that removes the plans, and Undo brings them back.
   Tests: `web/src/lib/outlineBuild.test.ts`, `mcp-server/src/writ.test.ts`
4. Through Claude, the outline maps scope point numbers to the scope, refuses a bad number, too many or no sections, and confirms only while the outline is open.
   Tests: `mcp-server/src/writ.test.ts` (saveOutline and confirmOutline), `mcp-server/src/levels.test.ts`
5. A piece in an odd state is flagged (for example writing without a confirmed outline).
   Test: `web/src/lib/stepViews.test.ts`
