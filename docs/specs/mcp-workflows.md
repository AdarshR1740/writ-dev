# Map: Writ's workflows through MCP
Status: draft (25 Dec 2026). The build order is not approved yet. Nothing here is built unless it says "exists".

This map lists every workflow a writer can run from an AI app, what exists, what is missing, and what the UI must show later.
Why this comes before the UI: [mcp-and-backend-first](../decisions/mcp-and-backend-first.md).

## Decisions this map follows (user, 25 Dec 2026)
1. **A piece can go all the way**: idea to signed off and exported, from the AI app. Sign-off needs the writer's clear yes in the chat. The record says that it was given through an AI app.
2. **Any AI app**: Claude, ChatGPT and Gemini can all use Writ through MCP.
3. **MCP is not Writ's own AI.** The AI app does the thinking. Writ stores the work, checks the rules and keeps the record. An MCP tool never starts Writ's in-app AI, so it never uses the company's provider key or budget.
4. **The writer approves each step**: scope, research, outline and each section.
5. **No new jobs for now.** The map covers what the web app does today.

## Who does what
| | Does |
|---|---|
| Writer | Decides: gives the brief and first-hand knowledge, approves each step, signs off |
| AI app | Thinks: asks, searches the web, drafts, checks, and shows the work in the chat |
| Writ | Keeps: rules, locks, versions, sources, the record of who approved what |

## The workflows at a glance
| # | Workflow | Starts when | Ends with | State |
|---|---|---|---|---|
| 0 | Connect an AI app | A writer adds Writ to their app | The app knows Writ's workflows | Claude and Antigravity only |
| 1 | Set up a company | No company, or a thin house file | House file and formats in place | Mostly exists |
| 2 | Feed the knowledge | The writer has a fact, a transcript, a source or a voice rule | It is saved and can be found | Almost all missing |
| 3 | Ask the material | A question about past work | An answer with its sources | Missing, backend exists |
| 4 | Plan a piece | An idea | A confirmed outline | Exists, with gaps |
| 5 | Write the sections | A confirmed outline | Every section marked written | Built, see [mcp-finish-piece](mcp-finish-piece.md) |
| 6 | Finish a piece | All sections written | Signed off | Built, without the comparison and the voice rules |
| 7 | Export a piece | Signed off | The text, or a WordPress draft | Built, see [mcp-export](mcp-export.md) |
| 8 | Image prompts | A caption is ready | Saved prompts | Exists |
| 9 | Keep a piece current | A review date, or a change | Confirmed as accurate, or a new version | Missing, backend exists |
| 10 | Repurpose | One or more finished pieces | New pieces with their research | Missing, backend exists |

A piece runs 4, 5, 6, 7. The format's recipe decides which steps it has, as in the web app. A post has beats, not sections.

## 0. Connect an AI app
1. The writer adds Writ's address in the AI app and signs in on Writ's page.
2. The app asks Writ what the writer can do, and gets the steps of the chosen workflow.

**Exists:** hosted server, sign-in, a list of allowed apps, labels with the app's name, 4 MCP prompts.

**Missing**
- **Guidance through a tool.** The steps of a workflow exist only as MCP prompts, and the server sends no general instructions. An app that does not show MCP prompts gets 29 tools and no method. New tool: `writ_get_workflow`. The prompts then return the same text.
- **Sign-in for ChatGPT and Gemini.** The consent page trusts only the addresses of Claude and Antigravity. Each new app needs an OAuth app in Supabase, its address in `web/src/lib/oauthConsent.ts`, and its id in `WRIT_OAUTH_CLIENT_IDS`.
- **Neutral words.** Tool texts, prompts and messages say "Claude".

**Risks, to test with a real account before any promise**
- ChatGPT uses one fixed return address only when the sign-in server supports a certain standard (RFC 9207). Otherwise each connection gets its own address ([OpenAI](https://developers.openai.com/plugins/build/auth)). Whether Supabase supports it is not checked.
- Gemini lets a person add a custom app only in its web app, with limits on age and country ([Google](https://support.google.com/gemini/answer/17209137)). A developer reports that its sign-in fails at the last step ([forum](https://discuss.ai.google.dev/t/gemini-app-spark-custom-apps-mcp-oauth-never-exchanges-the-code-cannot-complete-request-on-oauth-redirect-googleusercontent-com/186405)).
- These come from search results on 25 Dec 2026, not from a test.

**UI later:** a "Connect your AI app" page with steps for each app, in place of "Writ in Claude".

## 1. Set up a company
1. Writer: names the company. AI app: creates it and adds the formats.
2. AI app: reads the writer's documents, or interviews them, and drafts the ideal customer, core voice and positioning.
3. Writer: approves each document. Writ: saves it.
4. AI app: drafts a style profile for each format in use. Writer: approves.

**Exists:** `writ_get_setup`, `writ_create_company`, `writ_add_formats`, `writ_get_context_documents`, `writ_save_context_document`.

**Missing:** step 4. A format's style profile can be read, not saved. Extend `writ_save_context_document`.

**UI later:** nothing new.

## 2. Feed the knowledge
1. Writer: gives a transcript, notes, a link, or a rule such as "never say leverage".
2. AI app: turns it into insight cards, a library source, or voice rules, and shows them.
3. Writer: approves, and marks each card public or internal. Writ: saves them.

**Exists:** `writ_add_expert_answer` only (one card, and only inside a piece).

**Missing tools:** `writ_save_cards`, `writ_save_voice_rules`, `writ_add_source`, and a way to list and correct what is there.

**Missing backend:** a function that adds a source to the library. Members can save cards and voice rules already. Only the server can add a source.

**UI later:** show which cards and rules came through an AI app.

## 3. Ask the material
1. Writer: asks, for example "what have we said about pricing?"
2. Writ: searches finished pieces, cards, the house file, approved research and the library.
3. AI app: answers only from what Writ returned, with the sources, and says when nothing covers it.

**Exists:** the database search (`search_material`). A signed-in member can call it.

**Missing tool:** `writ_search_material`.

**Limit:** it finds words, not meaning. "Pricing" does not find "what we charge".

**UI later:** nothing new.

## 4. Plan a piece
1. **Brief.** Writer: idea, format, goal, keyword. Writ: creates the piece.
2. **Scope.** AI app: proposes one question and the points. Writer: approves.
3. **Research.** AI app: first uses cards and library sources, then searches the web. Writ: checks each quote against its page. Writer: approves or rejects each item.
4. **Outline.** AI app: proposes sections, or beats for a post. The alignment check is optional. Writer: approves.
5. **Change of mind.** Writer: asks to go back a step. AI app: says what that affects. Writ: opens it again.

**Exists:** steps 1, 2 and 4, and step 3 without cards, library sources and quote checks.

**Missing tools:** use cards and library sources as research, save a link that the writer gives in a format without web search (Writ refuses it today, so only the writer's own words can be saved there), change the brief, `writ_reopen_step` (scope, research, outline).

**Missing backend:** quote checks for research that comes through MCP. The code that compares a quote with its page exists, but only inside Writ's own search. It uses no AI. The functions that reopen a step exist.

**UI later:** show "quote checked" or "not found on the page" on research from an AI app.

## 5. Write the sections
For each section, in order ([mcp-short-flow](mcp-short-flow.md)):
1. AI app: collects the research and prepares the talking points.
2. AI app: drafts, runs the checks, and shows the points, the text and what is still open.
3. Writer: changes or approves. AI app: saves the final text.
4. Writer: says the section is done. Writ: marks it written.

**Exists:** all four steps ([mcp-finish-piece](mcp-finish-piece.md)). The first, second and third points below are built.

**Was missing**
- **Save over the writer's own text, with their yes.** Today a draft never replaces text that the writer changed. That is right for a draft, but it also blocks a change that they asked for in the chat. It needs an explicit "replace", refused when the text changed after the AI app read it.
  The section must still count as started by AI in the sign-off record.
- **Formats with AI drafts switched off.** Writ refuses a draft there, so such a piece cannot be written through MCP. Open question: is that still right, or may the AI app save text that the writer dictated?
- **Mark as written, and open again.** Tool: `writ_mark_sections`.
- **The record of AI drafts.** Writ's own drafts leave an entry in the piece's history. Drafts through MCP do not. This needs a small backend function.
- **Add a source while writing.** Not built. The research of a section closes when its points are saved, so a source that the writer asks for at the draft cannot be added.
- **Write like a leader.** Not built. The saved leader voices cannot be read through MCP.

**UI later:** show which app wrote or changed a section. Show when a section was marked written through an AI app.

## 6. Finish a piece
1. AI app: runs the final scope check and the SEO and GEO check, and shows them with the whole text. Writer: decides what to fix.
2. AI app: compares the piece with earlier pieces: contradictions, repeats, links.
3. Writer: records the customer's approval, when the format needs it.
4. AI app: shows the whole text and the record: sources, approvals, sections started by AI.
5. Writer: gives a clear yes. Writ: signs it off, and refuses when a rule is not met.
6. AI app: proposes voice rules learned from this piece. Writer: chooses which to keep.

**Exists:** steps 1, 3, 4 and 5 ([mcp-finish-piece](mcp-finish-piece.md)). The database keeps the rules for sign-off: all sections written, final check run, customer approval, an editor when the company needs one.

**Missing tools:** save the comparison with earlier pieces. Step 6 uses the voice rules tool of workflow 2.

**This reversed a rule:** the prompts and the README of the MCP server said that there is no sign-off in chat.

**UI later:** the sign-off record shows the app.

## 7. Export a piece
1. Writer: asks for the text or for a WordPress draft.
2. Writ: gives Markdown or HTML, with sources and the disclosure line if wanted, or sends the draft to WordPress.
3. Writ: records the export.

**Exists:** the WordPress function, and the record of an export.

**Missing tools:** `writ_export_piece`, `writ_send_to_wordpress`.

**Missing backend:** the code that builds Markdown and HTML runs only in the browser. It must also run on the server. The WordPress function takes finished HTML, so it needs this too. Whether it accepts a sign-in from an AI app is not tested.

**Stays in the web app:** the Word file, "Copy formatted", and connecting a WordPress site.

**UI later:** nothing new.

## 8. Image prompts
Exists in full: read the input, write three prompts, approve, save. It only needs the neutral words of workflow 0.

## 9. Keep a piece current
1. Writer: asks what is due for review, or names a piece.
2. AI app: reads it, looks for figures and claims that are out of date, and shows them.
3. Writer: confirms that it is still accurate, or starts a new version and chooses which research to keep.
4. A new version goes through workflows 4 to 7.

**Exists:** the database functions for both choices, and the review dates.

**Missing tools:** read a finished piece with its versions and review date, `writ_confirm_still_accurate`, `writ_revise_piece`.

**UI later:** nothing new.

## 10. Repurpose
1. Writer: picks the source pieces, the shape (split, adapt or combine) and the target format.
2. AI app: proposes the plan: each new piece, its angle, its research and the gaps.
3. Writer: approves. Writ: creates the pieces with their approved research.
4. Each new piece goes through workflows 4 to 7.

**Exists:** the plan table and the function that creates the pieces. Members can save a plan.

**Missing tools:** `writ_save_repurpose_plan`, `writ_create_from_plan`.

**UI later:** nothing new.

## What stays in the web app only
- Accounts, team, invitations and roles
- AI provider keys, models, budget and prompts (these belong to Writ's own AI)
- Changing a format's recipe
- Connecting WordPress
- Deleting pieces, companies and accounts

## Rules for every new tool
- It runs as the signed-in writer. The database rules are the same as in the web app.
- A tool that ends a step, signs off, replaces text or sends something out takes `writer_approved`, and its text says when to set it. Writ cannot see the chat, so it trusts the app on this. The record therefore names the app.
- A tool that writes to a step takes that step's lock and refuses when the step changed after it was read (`mcp-server/COMPATIBILITY.md`).
- Names in this map are working names. Related jobs share one tool where that stays clear, because a long tool list makes every app choose worse.

## Suggested build order (not approved)
| Round | Workflows | Why |
|---|---|---|
| 1 | 5 and 6, plus `writ_get_workflow` from 0 | A piece can be finished from the chat. The database rules mostly exist |
| 2 | 7 | The text comes out, so the whole path works |
| 3 | The rest of 0 | ChatGPT and Gemini, once there is a whole path to use |
| 4 | 2 and 3 | Better pieces: own knowledge goes in and can be found |
| 5 | The gaps in 4 and 1 | Quote checks, own material as research, going back a step, style profiles |
| 6 | 9 and 10 | Work on finished pieces |

Each round gets its own spec with acceptance criteria before any code.
