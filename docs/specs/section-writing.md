# Spec: Section research, brief, writing and checks
Status: built
Size: small

Written after the code (checklist 9.6). Test paths are relative to the repo root.

The page itself was redesigned on 25 Dec 2026: see [writing-redesign](writing-redesign.md). The criteria below still hold. That spec adds to 4 to 9 and 13.

## Goal
Each section gets its own research and bullet-point brief, is written by hand with autosave, and is checked for grammar, facts and scope.

## Acceptance criteria
1. A section whose research is finished, or that is being written, is refused for new research. A just-in-time piece needs the earlier sections written first. A prepare run does not search again when the section already has approved sources.
   Test: `supabase/functions/research/index.test.ts`
2. Approved piece-level items can be copied into a section.
   Test: `mcp-server/src/writ.test.ts` (useResearch)
3. A brief refuses unknown research numbers, written sections and an unconfirmed outline.
   Test: same file (saveSectionPoints).
4. The Writing step opens the first section not yet written and shows progress. It says writing is complete when every section is written. After "Mark section written", the next unwritten section opens.
   Test: `web/src/components/WritingStep.test.tsx`
5. Text saves 900 ms after typing stops. Only the last text is saved. A save failure shows the error.
   Before the page goes to another section or step, unsaved text is saved first.
   Test: same file.
6. If the server text changed, a conflict is shown instead of overwriting. The writer can take the saved version or keep their own.
   Test: same file.
7. A section held by someone else is not saved, and a banner shows who holds it. If the lock cannot be taken, nothing is saved.
   Test: same file.
8. An empty section cannot be marked written. Marking saves first, then completes the section. A lost lock blocks it with a reason.
   Test: same file.
9. A written section can be reopened. The only section cannot be deleted.
   Test: same file.
10. Claude never overwrites what the writer wrote. It refuses a written section, unprepared sections, empty text and `#` headings.
    Test: `mcp-server/src/writ.test.ts` (saveSectionDraft)
11. AI revise needs text and feedback, and a passage that appears exactly once. It drops edits that are missing, repeated, unchanged or empty, and drops overlaps.
    Test: `supabase/functions/ai/writing/section.test.ts`
12. Word counts do not count heading or list marks.
    Test: `web/src/lib/wordCount.test.ts`
13. Grammar, fact and scope checks give per-item results: grammar suggestions can be accepted or ignored, fact check flags unsupported claims, scope check says met, partly or missing with evidence and no score.
    What the page does with the results: `web/src/components/writing/SectionChecks.test.tsx`, `web/src/lib/checkFlags.test.ts`. What the model finds: no test (only the lock and the prompt text: `supabase/functions/ai/prompts.golden.test.ts`).
14. A section drafted with "Draft with AI" is recorded as `ai_then_writer`.
    Test: `mcp-server/src/writ.test.ts` (saves as text and AI draft).

## Out of scope
- SEO and GEO checks are not covered by a test here.
