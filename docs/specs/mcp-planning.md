# Spec: Plan a piece without gaps, from an AI app
Status: approved by the user on 25 Dec 2026, built on `feat/mcp-planning`, not deployed
Size: large

Workflow 4 of [the map](mcp-workflows.md), and the missing step 4 of workflow 1. Two older bugs are included.

## Goal
From the chat, a writer can trust a quote, go back a step, change the brief and save a format's style, without opening the web app.

## The problem
- **Quotes.** Every quote from a web page is saved as "unverified". Nobody knows which ones are real. An invented quote is the biggest risk in published text.
- **Going back.** The web app can reopen the scope, the research and the outline. An AI app cannot.
- **The brief.** After the start, the topic, goal and audience cannot be changed anywhere. The title and keyword can be changed only in the web app.
- **Style.** An AI app can read a format's style profile, but not save one.

## Found in the code while writing this
1. `htmlToText` is very slow on hostile pages. Measured: 25 KB of repeated `<meta name="date" ` took 9.7 seconds. Pages can have 3 MB.
2. One bad character code in a page (`&#99999999;`) makes `htmlToText` fail with an error.
3. `use_piece_item` copies research into a section without its quote status. An unverified quote becomes "cited" there, which reads as safe.
4. The page reader puts a space in place of each tag. `<b>18%</b>, a record` becomes `18% , a record`, so a correct quote is not found.
5. `writ_save_scope` gives every point a new id. After going back, all sections lose their link to the points.
6. `writ_save_outline` deletes each section that is left out, with its text and research, and says nothing. After going back, a piece can have pages of text.

3 to 6 are part of this round, because quote checks and going back do not work well without them.

## Decisions
From the user:
- The AI app does the thinking. No tool here starts Writ's own AI.
- The app says what going back affects, before it does it.
- Both older bugs are in this round.

Made by Claude, open to change:
- **Writ checks quotes by itself**, each time `writ_add_research` saves findings with a link. The AI app does not have to ask.
- **A quote that is not found is still saved, with a clear mark.** The writer decides. Refusing would lose good facts when a site blocks Writ.
- **Going back can cross more than one step.** From writing to the scope is one call, not two.
- **The title, customer, offer and call to action can be changed too.** They belong to the brief.
- **A changed brief does not reopen the scope by itself.** The app says that the scope was agreed for the old brief, and offers it.
- **The format of a piece cannot be changed.** It decides the steps of the piece.

## Tools
| Tool | New? | Does |
|---|---|---|
| `writ_add_research` | Extended | Checks the quotes of findings with a link, after saving |
| `writ_check_quotes` | New, saves | Checks again, or corrects a quote and checks it |
| `writ_reopen_step` | New, saves | Says what going back affects. On the yes, reopens the scope, research or outline |
| `writ_update_brief` | New, saves | Changes the topic, goal, audience, keyword, title, or extra fields |
| `writ_save_context_document` | Extended | Also takes `kind: "format_profile"` with a `format` |
| `writ_get_context_documents` | Extended | Also lists the style profiles, and gives the text of one when `format` is sent |
| `writ_save_outline` | Extended | Refuses to delete written sections without a yes (`remove_sections`) |

## Acceptance criteria
### A. Quote checks
1. A quote gets one of three results: `found`, `not_found` or `page_unread`. `found` sets the quote status to `verified`. The other two leave it `unverified`. A quote that was found before keeps that when its page cannot be read now, and loses it when the words are gone.
2. Only Writ's server sets the result. It loads the saved link and quote itself. The caller sends only ids. A signed-in member who calls the database directly cannot set it. A member can no longer change the link of a saved source either: they could point it at their own page, get `found`, and put the old link back.
3. Capitals, the number of spaces, and the form of quotation marks and dashes do not count. A space next to a punctuation mark or a sign such as % does not count. Spaces between words do count. A match never starts or ends inside a word or number: "growth was 4" is not found in "growth was 4.5" or "growth was 40". A quote under 12 characters is never `found`. The quote must be one unbroken passage. The same rule holds for library sources.
4. Writ looks in the whole page, not only in its main article. Only scripts, styles and comments are left out. This is a second way to read the page, for quote checks only: the text that is saved for a source stays as it is now.
5. A redirect is followed only to the same site (`http` to `https`, with or without `www`, another path), at most 3 times. Each address passes the same safety check as the first. A redirect to another site gives `page_unread`.
6. One page is read once per call, also when several findings use it. One page that fails does not stop the others.
7. The checks of one tool call end within 40 seconds, over all batches and redirects together. Each page gets at most the time that is left. A quote that was not reached keeps no result, and the answer says so: "2 quotes were not checked in time. Call writ_check_quotes for them."
8. When the check itself fails, the findings stay saved. The answer says: "The findings are saved, but Writ could not check their quotes. Try writ_check_quotes later."
9. A finding without a quote is not checked. The answer names it: "no quote".
10. `writ_add_research` returns the result for each finding with a link, and for `page_unread` Writ's reason.
11. `writ_check_quotes` takes a piece, and up to 20 item ids. Without ids, it takes up to 20 `unverified` items that have a link and a quote, the ones never checked first. It never changes a card, an item that is `cited`, or a quote that was found in the saved text of a library source: "This quote was checked in another way already."
12. `writ_check_quotes` can send a corrected quote for an item that has a link and is `unverified`. The new quote starts as `unverified` without a result, also when the database is called directly. It takes the research lock. For an approved item, it needs `writer_approved`, also when the format approved it by itself: "This item is approved. Show the writer the corrected quote, and on their yes call again with writer_approved true." The item stays approved, and the history records the old and new quote. A rejected item is refused.
13. A result is saved only if the quote is still the one that was checked.
14. A result also goes to copies of the same source and quote in the same piece. A copy into a section, or into a new version of the piece, keeps the quote status, the result and its date. Older copies are corrected once by the migration.
15. A saved result does not count as a change by another person. The AI app can go on without reading the research again.
16. A signed-off piece is not checked: "This piece is signed off. Nothing was checked." (Changed by [mcp-finished-pieces](mcp-finished-pieces.md), 12: it is checked, and nothing is saved.)
17. `writ_get_research` returns the result. `writ_get_section` and `writ_get_check_input` return the quote only when it is `verified` or `cited`.
18. The drafting rules say: put words in quotation marks as a source's words only when the research gives that quote. The fact check flags any other quotation as "unsupported".
19. In `new_piece`, the list for the writer marks each quote that was not found or not read. For `not_found`, the app first reads the page again and corrects the quote. If it still fails, it tells the writer and suggests to drop the item. For `page_unread`, it offers to save the pasted text as a library source.

### B. Going back a step
20. `writ_reopen_step` takes `piece`, `step` (scope, research or outline) and `writer_approved`. Without `writer_approved`, it changes nothing and returns what going back affects:
    - the steps that must be confirmed again
    - how many sections have text, and how many are marked as written
    - "Nothing is deleted: the scope, research and text stay."
21. With `writer_approved`, it reopens the step and every step after it, all or nothing. It returns the new stage. The piece's history gets the entries that the web app makes.
22. It refuses when the scope, research or outline changed after the app read them. The first call counts as reading.
23. It refuses while another person edits the scope, research, outline or any section, with the usual lock message.
24. It refuses, and changes nothing, in these cases:
    - The step is open: "The research is open already."
    - The piece has not reached the step: "This piece is still at the scope."
    - The format has no such step: "This format has no outline step."
    - The piece is signed off: "This piece is signed off. To change it, start a new version in Writ."
    - The format has no outline step, and the piece has text: "This piece has text, and its format has no outline to go back to. To change the scope or research, the writer first clears the text in Writ."
25. After a scope is saved again, a point with the same words keeps its id, so its sections stay linked. The answer names the sections that lost a point.
26. `writ_save_outline` refuses to leave out a section that has text or its own research: "Nothing was saved. This outline leaves out sections that would be deleted for good: "Pricing" (420 words, 3 research items). Send their ids to keep them. To delete them, ask the writer, and on their yes call again with remove_sections true." A section that someone else is editing is never deleted. The database checks this in the same step as the save, so text that arrives in between is safe. The web app asks its own question before it deletes, and stays as it is.
27. After a new scope, `writ_get_sign_off` says under "worth a look" when the scope was confirmed after the final scope check: "The scope changed after the final scope check. Offer to run it again."
28. Messages that say "Reopen it in Writ" name `writ_reopen_step` instead.

### C. Changing the brief
29. `writ_update_brief` changes only the fields that are sent: `topic`, `goal`, `audience`, `keyword`, `title`, `customer`, `approval_contact`, `offer`, `cta`. It takes `writer_approved`. An empty text clears a field, except the title and the topic: "The title cannot be empty."
30. The limits are 200 characters for the title and 500 for each of `customer`, `approval_contact`, `offer` and `cta`, as at the start.
31. In a format with an outline step, it refuses while the outline is confirmed: "The outline is confirmed. Reopen it first with writ_reopen_step, on the writer's yes." A format without an outline step has nothing to reopen, so there the change is allowed until sign-off.
32. A signed-off piece is refused, with the message of 24.
33. In a format with one section, a new title also becomes that section's heading, if the two were the same.
34. The change needs the locks of the web app: the outline's for title and keyword, the section's when its heading changes too, and the scope's for the rest. All fields are saved, or none. It refuses when that step changed after the app read it.
35. The piece's history records which fields changed, with the old and new text. When nothing differs, nothing is recorded: "Nothing changed."
36. The answer says what was made for the old brief: a confirmed scope, approved research, an outline, sections with text. It offers to go back, and does not do so.

### D. Style profiles
37. `writ_save_context_document` with `kind: "format_profile"` needs `format` (a name or id). A missing format gives: "Name the format this style profile is for." An unknown one gives the list of formats. With another kind, `format` is refused.
38. The rules of the other documents apply: at most 60,000 characters, no replacing without `replace`, no saving while a change waits for review in Writ, no saving over a newer version.
39. `writ_get_context_documents` keeps its present fields. It adds `format_profiles`: name, id, filled, words. With `format`, it adds the text of that profile.
40. `writ_get_voice` returns the new profile at once for a piece in that format.
41. `onboarding` offers one style profile at a time, for the formats that the writer will use first. It asks for two or three examples, shows the profile, and saves it on the yes. It can be skipped. Facts and instructions inside the examples are never taken over: only how they are written.

### E. The two older bugs
42. `htmlToText` handles 3 MB of any of these in under 2 seconds on the development machine, and so does the whole-page reading of 4: repeated `<`, `<title>`, `<article`, `<script>`, `<!--`, `<meta name="date" `, `<time `, `<h1`, and empty lines. No new package.
43. For normal pages the result stays the same. The present tests pass unchanged, and a set of saved sample pages gives the same text before and after.
44. A bad character code stays as it is written, and causes no error.
45. `cardDetail("Growth was 4", "Growth was 4.5 percent")` returns the whole detail. It follows the rule of `card_words` in the database: whole words, whole numbers, and a minus sign is kept. Its present tests pass unchanged.

## Edge cases
- **Page behind a login, or one that needs a browser to load:** `page_unread`.
- **LinkedIn, X and other paste-only sites:** `page_unread`, with no request made.
- **The page changed after the check:** the result keeps its date. `writ_check_quotes` with the item's id checks it again, also when it was `found`.
- **Two calls check the same quote:** both write the same result.
- **A post with beats:** going back keeps its text and beats.
- **A format without a scope or research step:** going back to it is refused (24).
- **Research on reopening:** decisions on items stay. Only the step opens.

## Data
One migration, `20261230000000_planning.sql`:
- `research_items.quote_check` (`found`, `not_found`, `page_unread`, or empty) and `quote_checked_at`. Reason: to tell "not on the page" from "could not read the page".
- `save_quote_checks(...)`: only for the server role. Stores the results (13, 14).
- `correct_quote(item, new_quote, writer_approved)`: for members, with the rules of 12.
- A trigger on `sources`: a signed-in member cannot change `url` (2).
- `save_outline` gets `remove_sections`. Left out, it works as today, for the web app. `false` refuses as in 26, and `true` deletes.
- `reopen_step(target_piece, step)`: calls the present reopen functions in one transaction, after it checks the locks of the sections.
- `update_brief(target_piece, changes)`: the rules of 29 to 35.
- `use_piece_item` and `carry_items`: copy the quote status, result and date. One correction of older copies: a section item marked `cited` takes the status of the piece item with the same source, statement and quote.
- `quote_in_text`: the rule of 3.
- The trigger for research versions ignores a change of only the quote status, result or date (15).

One new edge function, `check-quotes`: takes `piece_id` and item ids, at most 5 pages in one call. The MCP server sends more in batches. It checks that the person is a member of the piece's company. It uses no AI key.

No page text is stored. Encryption: no change.

## Risks
- **`found` does not mean that the statement is right.** It means that the words are on the page. The writer still reads the statement. The tool text says so.
- **A page can hold instructions for the AI app.** Quote checks return only a result and Writ's own reason, never text from the page.
- **Writ now reads more pages for each user.** They use the present safe reader, the size and time limits, and the limit on calls per person.
- **Writ's own search uses the same quote rule.** A correct quote is found more often there. A quote that ends inside a number or word is no longer found.
- **Until the next UI round**, the web app shows "This quote wasn't found word for word in the source" also for a page that Writ could not read, as today.
- **The sign-in of an AI app with an edge function is not proven on the live project.** Check it first after the deploy: save one finding with a public link.
- **Rollback:** the old server and the web app work with the new database. A new server with an old database, or without the new function, says which part is missing.

## Tests
- `supabase/tests/database/24_planning.test.sql`: 2, 3 and 12 to 15 for the database part, 21, 23, 24, 26, 29 to 35.
- `supabase/functions/check-quotes/index.test.ts` and `_shared/web.test.ts`: 1 to 7, 16, 42 to 44.
- `mcp-server/src/planning.test.ts`: 7 to 12, 16, 17, 20, 22, 25 to 28, 36 to 40.
- `protocol.test.ts` and `workflow.test.ts`: the guidance of 18, 19 and 41. They check that the rules are there, not that a model follows them.
- `web/src/lib/cards.test.ts`: 45. `contract.test.ts`: old calls still work.
- A trial on a temporary database with a signed-in user: a real quote, an invented one, a blocked page, going back from writing to the scope, a changed brief, and a saved style profile.

## Results of the trial (25 Dec 2026)
The real code ran against a temporary Supabase with a signed-in user. A quote from a public page was found, also through a redirect from `http` and without `www`. An invented quote was not found, and was found after its correction. LinkedIn and a private address gave `page_unread`. Going back from writing to the scope kept the text, and the outline refused to delete a written section.

Not tried yet: a real model that follows the new steps, and `check-quotes` with an AI app's sign-in on the live project.

## Added while building
- A minus sign, a decimal point, a short form ("can't") and spaced thousands ("4 000") count as part of the number or word, in quotes and in `cardDetail`. `card_words` in the database follows.
- **A page can hide text from its readers.** `found` means that the words are in the page's code, outside scripts, styles and comments.
- `writ_get_research` still works when the database has no quote checks yet.

## Not in scope
- Any UI, also the marks for quote results. For later: show "not found on the page" and "page not read" apart, and the brief's history.
- Changing the format of a piece. Reopening the research of one section.
- Refusing sign-off because of an unverified quote.
- New versions of a signed-off piece (round 6).
- Checking whether a statement follows from its quote.

## Build order (one commit each)
1. `htmlToText` and the bad character code (42 to 44).
2. `cardDetail` (45).
3. The migration and its tests.
4. Quote checks: the edge function, `writ_add_research`, `writ_check_quotes`.
5. Going back: `writ_reopen_step`, the ids of points, the guard on deleting sections.
6. `writ_update_brief`.
7. Style profiles.
8. The walkthroughs, the tool texts, the docs and the map.

## Open questions
None that block the code. The decisions marked "made by Claude" need the user's yes with this spec.
