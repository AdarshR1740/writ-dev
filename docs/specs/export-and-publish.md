# Spec: Export and WordPress publish
Status: built
Size: small

Written after the code (checklist 9.6). Test paths are relative to the repo root.

## Goal
A signed-off piece leaves Writ as formatted text, Word, HTML, Markdown, or a WordPress draft.

## Acceptance criteria
1. Sections become headings, paragraphs and lists. Numbered lists, `####` sub-heads and tables are read. HTML is escaped, and only http and https links are kept.
   Test: `web/src/lib/exportDoc.test.ts`
2. Body HTML can include a sources list and the disclosure line. The meta title and description go in the document head.
   Test: same file.
3. Markdown is written, and file names are safe.
   Test: same file.
4. Main headings export as `##` and sub-headings as `###`. A section with no level counts as a main heading.
   Tests: `web/src/lib/assemble.test.ts`, `web/src/lib/assembleSync.test.ts` (web and edge copies stay in step)
5. Only editors connect or remove a WordPress site. The site must be https, with a username and a long enough application password. A private address is refused before any request. A bad login, a site with no REST API, a redirect, an unreachable site and a user who cannot create posts each get their own message.
   Test: `supabase/functions/publish/index.test.ts`
6. The application password is checked against the site, then stored encrypted and never shown again.
   Tests: same file; `supabase/functions/_shared/crypto.test.ts`
7. Only a signed-off piece with text, and a connected site, can be sent. It is sent as a draft post. The export is recorded in the piece's history. A lost history entry does not turn a sent draft into an error.
   Test: `supabase/functions/publish/index.test.ts`
8. "Copy formatted" keeps headings, lists and links when pasted into Google Docs, WordPress or Webflow.
   Test: none (manual).
9. The Word (.docx) file opens in Word.
   Test: none (manual).

## Out of scope
- Publishing a post live. Writ sends drafts only.
