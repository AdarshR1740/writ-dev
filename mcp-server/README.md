# writ-mcp-server

Writ's method inside Claude. Claude reads a section's brief from Writ (talking points, approved research, the company's voice), drafts it on the writer's own Claude subscription, and saves the draft back to Writ for the writer to review. Version 0.1 is a thin test of the idea: it reads and saves through the same Supabase backend as the Writ web app, with the writer's own login, so Writ's access rules apply.

## Tools

The full, always-current reference (every tool, what it does, when it is used, its parameters) is [docs/TOOLS.md](docs/TOOLS.md), and the Writ app shows it on its **Writ in Claude** page. Both are generated: `npm run docs:update`. The table below is a summary.

| Tool | What it does |
|---|---|
| `writ_list_pieces` | The writer's pieces: code, title, stage |
| `writ_get_piece` | Brief, reader's question, outline with each section's id, status and whether it is prepared |
| `writ_get_section` | Everything needed to write one section: purpose, outline, talking points with evidence, numbered approved research with URLs, planned structure, current text |
| `writ_check_piece` | Read-only health check: what the writer will see on each step in Writ right now, and anything that looks wrong or stuck, each with what to do. Run it after saving an outline, reopening something, or finishing a step |
| `writ_get_voice` | Core voice, format profile, audience, positioning, learned voice rules |
| `writ_get_setup` | Where the writer stands: their companies, each with its formats, how much of the house file is filled in (and whether it is ready), and its piece count. An empty list means a brand-new writer |
| `writ_create_company` | Creates the writer's company through Writ's `create_company` (they become its owner; only a client owner, or an owner or editor in the client, can add one). A company can't be deleted from here, so the name is confirmed first |
| `writ_add_formats` | Switches on Writ's standard formats for a company (blog, LinkedIn, case study, carousels, scripts, newsletter and more), each with its workflow recipe. Skips formats it already has. Style profiles start empty |
| `writ_get_context_documents` | The text of the house-file documents: ICP, core voice, positioning, strategy notes. Lists the style profiles, and gives the text of one |
| `writ_search_material` | Searches the company's own material by words: finished pieces, cards, the house file, approved research, the library. Marks what comes from an internal card |
| `writ_list_knowledge` | Lists cards, voice rules or library sources with their ids |
| `writ_get_source` | The saved text of one library source, in parts |
| `writ_save_cards` | Adds 1 to 15 insight or data cards, or corrects cards by id. Internal unless told otherwise |
| `writ_save_voice_rules` | Adds, corrects or removes voice rules, only from the writer's own words |
| `writ_save_source` | Puts a link (Writ reads the page) or a text in the library, sets its tags, or takes it out. Needs the `knowledge` migration |
| `writ_save_context_document` | Saves one house-file document, or a format's style profile, as Markdown. Refuses to replace existing text unless the writer agreed |
| `writ_start_piece` | Creates a new piece through Writ's `create_piece` (Writ assigns the code). A real change: only after the writer confirms the brief |
| `writ_update_brief` | Changes the brief after the start. Not while the outline is confirmed. Needs the `planning` migration |
| `writ_reopen_step` | Goes back to the scope, research or outline. Says what it affects first. Needs the `planning` migration |
| `writ_save_scope` | Saves the scope draft: the one reader question and the points. Only while the scope step is open |
| `writ_confirm_scope` | Confirms the scope through Writ's `confirm_contract`, which moves the piece to research |
| `writ_get_research` | A piece's (or one section's) research items, with ids, status, sources and whether the quote was checked |
| `writ_add_research` | Saves findings from the web, from cards (`card_id`) or from the library (`source_id`) as unreviewed items and has Writ look for each quote on its page. Needs the `add_research_findings` and `planning` migrations and the `check-quotes` function |
| `writ_check_quotes` | Checks quotes against their pages again, or corrects a quote. Needs the `planning` migration and the `check-quotes` function |
| `writ_review_research` | Records the writer's approve / reject decisions, through Writ's `review_item` |
| `writ_complete_research` | Finishes the research step through Writ's `complete_piece_research` (moves the piece to the outline) |
| `writ_save_outline` | Saves the outline draft (headings, a line of direction, which scope points each serves). Open outlines only. Refuses to delete sections with text or research without the writer's yes. Needs the `planning` migration |
| `writ_confirm_outline` | Confirms the outline through Writ's `confirm_outline` (moves the piece to writing) |
| `writ_use_research` | Copies approved piece research into a section so its points can cite it |
| `writ_save_section_points` | Saves a section's talking points, then has Writ finish the section's research and confirm its brief so it is ready to draft |
| `writ_get_check_input` | Everything one check needs, numbered the way the save tools expect: the outline's alignment check (with its rules and a `basis`), one section's checks (with its `content_rev`), or the final checks on the whole piece |
| `writ_save_alignment_check` | Saves the alignment check of the outline (`outline_alignment`): does it still fit the idea, and answer the core question? Refused when the outline, scope or brief changed since it was read. Needs the `outline_alignment` migration in Writ |
| `writ_add_expert_answer` | Saves something the writer knows from their own work as an insight card and approved research (Writ's `add_answer_to_research`) |
| `writ_save_section_checks` | Saves a section's grammar, fact, Reads well and scope check results in the app's fields, stamped with the text version they were run on |
| `writ_save_final_checks` | Saves the final scope check and the final SEO/GEO check (with meta title and description) |
| `writ_save_section_draft` | Saves a draft as the section's AI draft (and as its text if the writer has none yet). Never overwrites the writer's text, unless they said yes (`replace_text`) |
| `writ_mark_sections` | Marks sections as written once the writer approves them, or opens them again |
| `writ_record_customer_approval` | Records who at the customer approved the piece, for formats that ask for it |
| `writ_get_sign_off` | The whole text, what still blocks sign-off, and the record of how the piece was made |
| `writ_sign_off` | Signs the piece off in the writer's name, after their clear yes. Only for exactly the text that was shown |
| `writ_get_workflow` | The steps and rules of a workflow, for an AI app that shows no prompts. The same text as the prompts below |
| `writ_export_piece` | The finished text as Markdown or HTML, the same as the web app's export |
| `writ_send_to_wordpress` | Sends a finished piece to the company's WordPress site as a draft, after the writer's yes to that site |
| `writ_get_finished_piece` | A signed-off piece as a whole: text, scope, and each approved fact with its source, date and the sections that use it |
| `writ_confirm_still_accurate` | Records the writer's decision that a finished piece still holds, and sets the next review date |
| `writ_revise_piece` | Starts a new version: a small correction of named sections, or a full revision. Says what it means first. Needs the `finished_pieces` migration |
| `writ_save_repurpose_plan` | Saves a plan for new pieces from finished ones (split, adapt, combine). Makes no piece |
| `writ_create_from_plan` | Makes exactly the pieces of the plan that the writer saw, once. Needs the `finished_pieces` migration |

Prompts:

- `new_piece` (type `/writ:new_piece`, optionally followed by your idea): takes a piece from idea to sign-off: the brief, scope, research, outline, each section's talking points and draft, a last review and the sign-off. Claude does each step first, shows it and asks once, and only confirms a step when you approve (`docs/specs/mcp-short-flow.md`). Saving research needs the `add_research_findings` migration (`supabase/migrations/20261127000000_add_research_findings.sql` in the Writ app repo) to be applied first.
- `add_knowledge` (type `/writ:add_knowledge`): turns a transcript, notes, a link or a rule into cards, library sources or voice rules, and saves them after one yes (`docs/specs/mcp-knowledge.md`).
- `finish_piece` (type `/writ:finish_piece` with the piece code): the last part of `new_piece`, for a piece that already has its text.
- `keep_current` (type `/writ:keep_current`, with a piece code or without): what is due for review, a check against sources and newer facts, then confirm it or start a corrected version.
- `repurpose` (type `/writ:repurpose`): a plan for new pieces from finished ones, and the pieces after your yes.
- `onboarding` (type `/writ:onboarding`; older Claude Code versions list it as `/mcp__writ__onboarding`): start here if you're new. It shows a skimmable guide to what you can do with Writ in Claude, then checks where you stand and takes you through what is left: create your company, then build your house file (ICP, core voice, positioning, optional strategy notes) from material you share, a link to your website or blog, or a short interview, saving each document only when you approve it. It ends by pointing you to `new_piece`. It mirrors the four-step setup in the web app, minus the AI key, which drafting in Claude doesn't need.
- `write_section` carries Writ's drafting rules (approved research only, sources linked in line, H3/H4 headings, the company's voice).

## Set up

```bash
npm install
npm run build
```

The server runs hosted. Setup, the OAuth app and the settings file are in [../docs/hosting.md](../docs/hosting.md). Add `https://<your host>/mcp` as a custom connector in claude.ai (Settings, Connectors), enter the OAuth app's client ID and secret under advanced settings, then sign in with your Writ account. No password is stored on your machine.

The local stdio server (`node dist/index.js`) has no sign-in and its tools answer with an error. It stays only so the tests and the contract and docs scripts can list the tools.

Then run the `onboarding` prompt for a guided tour, or ask Claude, for example: *"Use the write_section prompt for section … of SI-0012"*, or *"Show my Writ pieces."*

## Run it locally

To try changes to the server in Claude Code before they are deployed. It sits beside the hosted connector under its own name, `writ-local`, and signs in the same way. It works on the **real cloud data**, so make changes only on test pieces.

Once:

1. In the Supabase dashboard (Authentication, OAuth Apps), create an app named "Claude local": type **Public**, redirect URI `http://localhost:3118/callback`.
2. Create `mcp-server/.env` (never in git) from `.env.example`, with `HOST=127.0.0.1`, `WRIT_PUBLIC_URL=http://localhost:3100`, the project's URL and anon key, and the new app's client ID in `WRIT_OAUTH_CLIENT_IDS`.
3. Add it to Claude Code, from the repo folder:

   ```bash
   claude mcp add --transport http --client-id <client-id> --callback-port 3118 writ-local http://localhost:3100/mcp
   ```

4. Start the server (below) and the web app (`cd web && npm run dev`). In a new Claude Code session type `/mcp`, choose `writ-local` and sign in. Supabase opens the consent page at the project's Site URL, which is the live site, and the live site refuses a localhost address. Don't press Refuse: change the start of the address to `http://127.0.0.1:5173`, keep the rest, sign in to Writ if it asks, and press Allow there. Use the number, not `localhost`: Supabase answers "unauthorized request origin" to `localhost`. Only the dev server accepts the connector's return address.

Each time:

```bash
npm run dev
```

It rebuilds and restarts the server after each edit in `src/`. A restart ends open sessions, so reconnect `writ-local` from `/mcp`.

## Formats and the workflow

A format has the same workflow in chat as in the web app. A long-form blog has the scope, research, an outline of sections, research and talking points for each section, the checks, a last review and sign-off. A post has light research and is planned in beats, as one text without headings. The writer can skip steps in each piece. Claude runs the checks itself, and saves the results in the same fields the web app uses, in the same shapes, so Writ shows them. They are advisory: none of them moves a stage. A section check is stamped with the section's text version, so the web app shows it as out of date once the text changes. The standard formats are switched on during onboarding. They come from `src/format-presets.ts`, which is **generated** from the Writ app's own presets (`node scripts/export-format-presets.mjs <path to the app repo>`). Formats that were added from chat before 0.4.0 had the long-form blog workflow, whatever their kind. The migration `20261227000000_format_presets_from_chat.sql` corrects those that nobody edited. An editor can change the others on the format's Workflow tab. The script checks every recipe with the app's own validation. Run it again when the app's presets change.

## What works today, and what doesn't yet

- A piece can go from idea to signed off in chat (`new_piece`). You can also draft one prepared section (`write_section`) or finish a piece that already has its text (`finish_piece`). You can export it there as Markdown or HTML, or send a WordPress draft. The Word file is in the web app.
- Research Claude finds is saved as unreviewed, with quotes that are **not** checked against the pages (the web app's own search verifies them). The writer approves each item, and Writ's rules still apply. Saving research needs the `add_research_findings` migration applied in Writ.
- Use the hosted connector. The old note that the Claude desktop app fails to run MCP prompts from local servers no longer matters, because there is no local sign-in. Check that the `new_piece` prompt runs from the hosted connector in the app you use.
- Saved drafts are marked as AI drafts, so sign-off still says the section started from one. A draft also leaves the same history entry as one by Writ's own AI (`section_ai_drafted`), and every history entry made through an app names that app. The database does both (`20261226000000_finish_through_apps.sql`).
- Sign-in is the hosted server's browser sign-in (OAuth). No password is stored on the writer's machine. The old local password mode was removed.

## Develop

```bash
npm run build && npm test
```
