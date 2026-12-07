# Spec: Insight and proprietary-data cards
Status: built
Size: small

Written after the code (checklist 9.6). Test paths are relative to the repo root.

## Goal
A company keeps its own facts, figures and insights as cards that research can suggest by topic.

## Acceptance criteria
1. Cards import from CSV, a JSON array, `{cards: [...]}`, or one JSON array per line. A missing column falls back to a default type. Problems are reported, not guessed.
   Test: `web/src/lib/cards.test.ts`
2. A card detail that only repeats the claim is dropped. A detail that starts with the claim keeps only what follows.
   Test: same file.
3. Cards are extracted from a transcript. A transcript that is too short or too long is refused, and so is a person outside the company. The cards come back for review and nothing is saved before that.
   Test: `supabase/functions/ai/index.test.ts` (extract_cards)
4. An estimate for extraction names the model and cost, asks no model and takes no lock.
   Test: same file.
5. Each card is marked public or internal.
   Test: none.
6. Suggestions by topic match words in the title, keyword and tags. The wildcard characters `%` and `_` and the backslash are escaped.
   Test: `web/src/lib/like.test.ts` (escaping). Topic matching: none.
7. Only editors delete cards.
   Test: `supabase/tests/database/04_editor_only_removal.test.sql` (database). Hiding the Delete button: no test.

## Out of scope
- Relevance ranking of suggestions (known limit).
