# Spec: Export a piece from an AI app
Status: built (25 Dec 2026), not released yet
Size: small

Workflow 7 of [the map](mcp-workflows.md).

## Goal
A writer gets the finished text out of the chat, or sends it to WordPress as a draft, without opening the web app.

## Acceptance criteria
1. `writ_export_piece` gives a signed-off piece as Markdown, or as HTML for a CMS. The text is the same, letter by letter, as the export in the web app: both use one set of rules, and a test compares the two copies.
   Tests: `mcp-server/src/export.test.ts`, `mcp-server/src/export-text-sync.test.ts`
2. The sources list and the disclosure line are off unless the writer asks. The result says how many sources there are, and what the line says.
   Test: `export.test.ts`
3. It also returns the meta title and description, a file name, the connected WordPress site, and when a draft was sent there before. With `format: "details"` it returns only this, and the history has no entry.
   Test: same file.
4. Each export is in the piece's history. When that entry cannot be saved, the writer still gets the text and is told.
   Test: same file.
5. A piece that is not signed off is refused, with what to do.
   Test: same file.
6. `writ_send_to_wordpress` needs `writer_approved` and the site that the writer agreed to. When another site is connected by then, nothing is sent: the MCP server and the function `publish` both check it. It sends a draft and never publishes.
   Tests: same file; `supabase/functions/publish/index.test.ts`
7. A refusal by WordPress or by Writ reaches the writer in plain words. When no answer comes back, it says that the draft may be there already.
   Test: `export.test.ts`
8. The history entry of a WordPress draft names the AI app too, although Writ's server writes it.
   Tests: `publish/index.test.ts`, `supabase/tests/database/21_finish_through_apps.test.sql`
9. After a sign-off, the walkthroughs offer the export once. `/writ:finish_piece` also offers it for a piece that is signed off already.
   Test: `mcp-server/src/protocol.test.ts`

## Not in scope
- The Word file and "Copy formatted". They stay in the web app. An AI app that can make files can make a Word file from the Markdown.
- Connecting a WordPress site. An editor does it in Team & settings, because it needs a password.
- Publishing a post live.

## Data
No new table or column. The migration `20261226000000_finish_through_apps.sql`, which is not released yet, also reads the app's id from an entry that Writ's own server writes, and puts the app's name in its place.
