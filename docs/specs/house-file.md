# Spec: House file
Status: built
Size: small

Written after the code (checklist 9.6). Test paths are relative to the repo root.

## Goal
A company keeps its ICP, positioning, strategy notes, core voice and one style profile per format as reviewed context documents that the writing steps draw on.

## Acceptance criteria
1. There is one section per kind of document. The ICP, positioning and core voice are marked required.
   Test: `web/src/lib/sections.test.ts`
2. Raw material comes from pasted text, uploaded files (.txt, .md, .markdown, .csv, .json, .docx, .pdf) or fetched URLs. A file of another type, or over 15 MB, is refused and the file is named.
   Test: `web/src/lib/files.test.ts`
3. Pasted text is cleaned: blank lines collapse, line endings are normalised, invisible characters are removed.
   Test: `web/src/lib/paste.test.ts`
4. Fetching a URL needs sign-in and company membership. It refuses private addresses before any request, does not follow redirects, and answers paste-only sites without a request.
   Tests: `supabase/functions/fetch-url/index.test.ts`, `supabase/functions/_shared/pinned-fetch.test.ts`, `supabase/functions/_shared/web.test.ts`
5. AI merges new material into a document as a proposal saved against the version it was based on. The document itself is not changed. With nothing to merge, the writer is told.
   Test: `supabase/functions/ai/index.test.ts` (consolidate)
6. The writer reviews a proposal as a redline and can accept, edit or reject it. A proposal made before a hand edit cannot overwrite that edit.
   Test: none for the redline screen.
7. Only editors delete house-file inputs.
   Tests: `supabase/tests/database/04_editor_only_removal.test.sql`, `web/src/components/DocumentWorkbench.test.tsx`

## Out of scope
- Voice rules learned from edits (see voice-memory).
