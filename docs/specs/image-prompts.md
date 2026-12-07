# Spec: Image prompts (Instagram image post)
Status: built
Size: small

Written after the code (checklist 9.6). Test paths are relative to the repo root.

## Goal
For the Instagram caption format, AI writes three tool-neutral image prompts that the writer can edit.

## Acceptance criteria
1. The Image prompts tab shows only when the recipe enables it. It is locked until a section has text. It is read-only once the piece is signed off.
   Test: `web/src/lib/imagePrompts.test.ts`
2. A full run needs all three kinds, trims each, and clears the "edited" mark.
   Test: `supabase/functions/ai/writing/images.test.ts`
3. Redoing one prompt keeps the others and their edits. It needs a full set saved first and the kind in the answer.
   Test: same file.
4. The sign-off summary says image prompts were written by AI, and says when they were edited.
   Test: `web/src/components/SignOffStep.test.tsx` (provenance)
5. Claude can read the image prompts. It saves all three kinds marked as AI-written, and refuses when the step is off, the caption is empty or the piece is signed off.
   Test: `mcp-server/src/writ.test.ts` (image prompts)

## Out of scope
- Generating the images.
