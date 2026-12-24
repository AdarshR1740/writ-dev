# Spec: Piece research
Status: built
Size: small

Written after the code (checklist 9.6). Test paths are relative to the repo root.

## Goal
Research finds sources with exact quoted passages, and a person approves or rejects every item before the outline unlocks.

## Acceptance criteria
1. Research needs sign-in, a piece in the writer's company, a piece at the research step, and a confirmed scope.
   Test: `supabase/functions/research/index.test.ts`
2. With no AI key, a used-up hard budget, or the step switched off, the run stops before the model. A provider with no web search is told so.
   Test: same file.
3. With Anthropic, each finding keeps the exact `cited_text` from the API. An answer with no citations adds nothing and still records the cost.
   Tests: same file; `supabase/functions/_shared/citations.test.ts`
4. With OpenAI, each quote is checked against the fetched page and marked verified or "not found, check before approving". For pasted sources on other providers, every quote is checked against the pasted text.
   Test: `supabase/functions/research/index.test.ts`; `supabase/functions/_shared/web.test.ts` (quote matching).
5. Only one person researches at a time. If someone takes the research lock while the model runs, nothing is saved.
   Test: `supabase/functions/research/index.test.ts`
6. Every item must be approved, rejected or edited. Unreviewed items come first. One item is open at a time; after a decision the next one to review opens by itself. Finishing is blocked until each is decided. The keys a, r, u, j and k work, and are ignored in a text box.
   Test: `web/src/components/ResearchStep.test.tsx`
7. A format with no review step approves items automatically.
   Test: same file.
8. A finished step is read-only and can be reopened.
   Test: same file.
9. A source added by pasted text or URL is saved with its findings. A URL already in the library is updated, not added twice. A page that cannot be fetched is still added, and the answer says no text was saved.
   Test: `supabase/functions/research/index.test.ts`
10. A source can be added to the library from an item, and taken out again (only a flag changes).
    Tests: `web/src/components/ResearchStep.test.tsx`, `supabase/functions/research/index.test.ts`
11. Every decision is written to `piece_events`.
    Test: none.

## Out of scope
- Real provider calls in tests. None is made.
