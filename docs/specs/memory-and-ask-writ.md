# Spec: Memory across pieces and Ask Writ
Status: built
Size: small

Written after the code (checklist 9.6). Test paths are relative to the repo root. This feature has no automated tests.

## Goal
Writ answers questions and flags conflicts using only the company's own material, and every answer points to a passage.

## Acceptance criteria
1. Both features search one place: finished pieces (current versions, by paragraph), cards, the house file, approved research and library sources.
   Test: none.
2. "Against what you've published" flags contradictions, repeated angles or stories, and earlier pieces worth linking. Each flag quotes the sentence and the earlier passage. A sentence the model did not copy word for word is marked for checking. Earlier versions of the same piece do not count. No scores.
   Test: none.
3. Ask Writ answers with numbered sources. When the material does not cover something, it says so and where it would belong.
   Test: none.
4. If nothing matches, Ask Writ answers without a model call.
   Test: none.
5. Ask Writ does not write or rewrite content. The conversation is private to each person and can be cleared.
   Test: none.
6. The panel shows the cost of a question once. The monthly budget still applies.
   Test: none.

## Edge cases
- Search is keyword-based (words OR-ed, ranked). It finds "pricing" but not "what we charge".

## Out of scope
- Meaning-based search (pgvector).
