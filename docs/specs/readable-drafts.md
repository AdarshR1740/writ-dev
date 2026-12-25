# Spec: Readable drafts and the "Reads well" check
Status: draft
Size: medium

## Goal
A drafted section reads as developed prose. It does not read as planning notes with verbs added.

## Problem
Drafts often give each planning note one flat sentence, with no reason and no link to the next point. The notes are clipped on purpose, for writing by hand. The AI drafter got the same notes and was never told to develop them. No check looked at this.

## Scope
1. A prose rule on every AI draft, in the web app and in the Claude connector. A company's custom draft prompt cannot remove it.
2. Each talking point says why it matters to the reader. When neither the research nor the brief gives a reason, Writ asks the writer for it.
3. A "Reads well" check on each section, in the web app and in the Claude connector.

## Acceptance criteria
1. Every draft prompt contains the prose rule: notes are raw material, full sentences, a reason for each main point, a link between points, reasoning allowed, no new facts.
   Test: `supabase/functions/ai/prompts.golden.test.ts` (section_draft), `mcp-server/src/protocol.test.ts`
2. The talking points prompt asks for the reason in "direction", and puts a question to the writer in "thin" when there is none.
   Test: `supabase/functions/ai/prompts.golden.test.ts` (section_points), `mcp-server/src/protocol.test.ts`
3. The check returns flags. Each has a kind (`fragment`, `copied_note`, `unexplained`, `jump`), the passage, the issue and a suggested replacement. There is no score.
   Test: `supabase/functions/ai/writing/checks.test.ts`
4. A flag is dropped when its passage is not in the text exactly once, changes nothing, or overlaps an earlier flag. At most 8 are kept.
   Test: `supabase/functions/ai/writing/checks.test.ts`, `mcp-server/src/writ.test.ts`
5. When the reason is not in the text, notes or research, the replacement is empty and the issue asks the writer a question. The check never invents a reason or a fact.
   Test: prompt text only (golden prose_check). What the model does with it: none.
6. The writer can accept or ignore each flag. A flag with no replacement can only be ignored. Nothing changes without a click.
   An ignored flag stays ignored after a reload, until the check runs again (since 25 Dec 2026, see [writing-redesign](writing-redesign.md), criteria 42 to 45).
   Test: `web/src/components/writing/SectionChecks.test.tsx`, `supabase/tests/database/20_ignored_flags.test.sql`
7. The result is tied to the text version it ran on. After an edit, the check shows "Edited since the last check. Check again."
   Test: `web/src/components/writing/SectionChecks.test.tsx`, `mcp-server/src/writ.test.ts` (stale text refused)
8. The switch is "Reads well" (`checks.prose`) in the format's workflow. It is on by default. It is off for slides, threads, scripts and webinar outlines, where short lines are normal. A workflow saved before the switch existed counts as on, whatever its format, until someone switches it off.
   Test: `web/src/lib/recipes.test.ts`, `mcp-server/src/writ.test.ts`
9. Saving the result needs the section's edit lock and raises the section's version, like the other checks.
   Test: `supabase/functions/_shared/call-locks.test.ts`, `supabase/tests/database/15_prose_check.test.sql`

## Failure
If the model call fails, nothing is saved and the text does not change. If someone takes over the section during the run, the result is not saved.

## Data
One new column, `piece_sections.prose_check`. It holds the flags, which quote the section's own text. It is deleted with the section.

## Out of scope
- Style profiles from published posts (next piece of work).
- Changing or redrafting existing articles.
- A whole-piece prose check.
