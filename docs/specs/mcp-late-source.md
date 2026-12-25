# Spec: Add a source while writing
Status: built (25 Dec 2026), not released yet
Size: small

## Problem
A section's research closes when its talking points are saved. When the writer then asked for a source, the AI app had to say no (found in the trial of [mcp-short-flow](mcp-short-flow.md)). A link that the writer gave in a format without web search, such as a case study, could not be saved at all.

## Goal
A source that the writer has seen and agreed to can be added at the moment they need it.

## Acceptance criteria
1. `writ_add_research` takes `approved_by_writer`. Then the findings are saved as approved, in the writer's name, and the history shows it. Without it, everything works as before.
   Tests: `supabase/tests/database/22_late_source.test.sql`, `mcp-server/src/writ.test.ts`
2. With it, a section that is being prepared or written takes new sources. A section that is marked as written does not: it must be opened again first. A signed-off piece takes none.
   Test: `22_late_source.test.sql`
3. The source is where the draft and the checks look for it: with the section when the format has research for each section, with the piece for a post, and in both for formats with several sections and no research of their own.
   Test: same file.
4. With it, a format without web search takes a link too, when the format allows the writer's own sources.
   Test: same file.
5. Someone from outside the company can add nothing.
   Test: same file.
6. The walkthrough says how: find the source, show it, add it on the writer's yes, then change the text.
   Test: `mcp-server/src/protocol.test.ts`

## Not in scope
- The same in the web app. The section's research stays closed there.
- Checking the quote against the page (see [mcp-workflows](mcp-workflows.md), workflow 4).

## Data
No new table or column. The migration `20261228000000_late_source.sql` gives `add_research_findings` one more argument, `approved`, which is false unless it is sent. The old server still works with it.
