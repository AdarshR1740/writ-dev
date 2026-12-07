# Spec: Voice memory and writing like a person
Status: built
Size: small

Written after the code (checklist 9.6). Test paths are relative to the repo root.

## Goal
Writ keeps an editable list of voice rules, learned only on request, and only AI drafting reads them.

## Acceptance criteria
1. Pasted rules are cleaned: bullets and numbers removed, headings, blank lines and duplicates skipped (including rules already saved), and intro lines ending in a colon skipped.
   Test: `web/src/lib/rules.test.ts`
2. A "write like" prompt names the person and role, leaves the role out when blank, and trims the profile.
   Test: `web/src/lib/sections.test.ts`
3. Rules are learned only when the writer runs "Learn from this piece". Nothing learns in the background. The writer chooses which rules to keep.
   Test: none.
4. Rules can be added, edited and removed by hand on the Voice memory page.
   Test: none.
5. Scope and research steps receive no voice or memory. Only AI drafting reads voice rules.
   Test: none. The golden test (`supabase/functions/ai/prompts.golden.test.ts`) pins the voice prompts (`section_voice`, `learn_voice`) but has no case for the scope or research prompts.

## Out of scope
- Learning in the background.
