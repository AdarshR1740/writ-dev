# Edge function contract

What the web app (and anything else) can rely on when it calls Writ's edge functions. The code is the authority: the request fields are in
`supabase/functions/_shared/schemas.ts`, the error format in `_shared/errors.ts`, the warnings in `_shared/warnings.ts`, the locks in
`_shared/call-locks.ts`. This page says what they promise. Update it in the same change as any of them.

## How to call

- Six functions, each one `POST` with a JSON body and a signed-in user's token: `ai`, `research`, `publish`, `provider-keys`, `fetch-url`, `check-quotes`.
- `check-quotes` is called only by the MCP server. The web app does not use it.
- The web app calls them only through `callFunction(name, body)` (`web/src/lib/supabase.ts`). It adds `client`, the id of the browser tab.
- Fields a function does not list are dropped. Every field is optional in the schema; the function checks the ones it needs.
- Text fields have length caps. Over the cap gives `too_large` (413) or `invalid_input` (400) before any work starts.

## Functions and their actions

| Function | Choose the step with | Values |
|---|---|---|
| `ai` | `task` (required) | see "ai tasks" below |
| `research` | `action` (required in practice) | `library`, `search`, `extract_source`; any other value, or none, answers "Unknown action." |
| `publish` | `action` | `save_target`, `remove_target`, `wordpress_draft` |
| `provider-keys` | `action` | `save`, `activate`, `remove`, `models` |
| `fetch-url` | none | takes `company_id` and `url`, returns the page text |
| `check-quotes` | none | takes `piece_id` and `items`, looks for each item's quote on the page of its link |

`ai` and `research` also take `mode: "estimate"`. An estimate calls no model and writes nothing. It answers
`{ model, input_tokens, output_tokens, cost_usd, month_spent, month_budget, budget_hard_limit, month_after }`.

## Request fields

`ai` reads these (all optional except `task`): `task`, `mode`, `client`, `company_id`, `piece_id`, `section_id`, `document_id`, `plan_id`,
`voice_id`, `question`, `message`, `text`, `feedback`, `excerpt`, `source_who`, `source_where`, `source_date`, `scope`
(`selection`, `part`, `section`, `outline`, `final`), `retry`, `web`, `edits`, `where`, `original`,
`replacement`, `check`, `format` (`1:1`, `4:5`), `only` (`literal`, `metaphor`, `graphic`). Which of them a task needs is checked in that
task's `prepare…` function in `supabase/functions/ai/`; the next sections list them. A missing one gives `invalid_input`
or a plain message from the task.
The other functions' fields are in `schemas.ts` (`researchBody`, `publishBody`, `providerKeysBody`, `fetchUrlBody`, `checkQuotesBody`).

## ai tasks

Tasks that call a model: `consolidate`, `extract_cards`, `contract_suggest`, `alignment_check`,
`seo_geo_check`, `seo_fix`, `outline_suggest`, `outline_build`, `beats_suggest`, `section_brief`,
`section_points`, `section_draft`, `section_revise`, `section_voice`, `image_prompts`, `grammar_check`, `fact_check`, `prose_check`, `contract_check`,
`learn_voice`, `repurpose_plan`, `ask`, `memory_check`.

Tasks that call no model and cost nothing: `prompts` (lists every prompt), `seo_fix_apply` (applies one accepted edit),
`section_revise_log` (records accepted revisions).

Removed in December 2026: `analysis`, `analysis_fix`, `analysis_verify`, `outline_structure`, `seo_geo_verify`, and `seo_geo_check` and
`seo_fix` for the outline (any `scope` but `final`). They answer 400 `unknown_task`, "This step was removed. Reload the page.", before a
lock or a model call. The `research` search with a `focus` (a gap search) gives the same message.

Tasks that write take the edit lock first, as the person asking, from their tab, before spending anything on the AI (`aiLockPlan`):

| Task | Lock taken |
|---|---|
| `alignment_check` | outline |
| `seo_geo_check` | final |
| `section_points` | the section, and research |
| `section_draft`, `grammar_check`, `fact_check`, `prose_check`, `seo_fix_apply` | the section |
| `contract_check` | the section when `section_id` is given, otherwise final |

An estimate takes no lock. If someone else holds the lock, the call is refused with `edit_locked` and nothing is spent. If the lock was
taken over while the AI ran, the answer is `edit_locked` with the AI's result in `unsaved`, so the writer does not lose it.

## Per task: what it needs, what it answers, what it writes

Read from the code on 6 Dec 2026. When in doubt, the task's own `prepare…` function wins; change this page with it. Every task also
accepts `mode: "estimate"` and `client`, and every run that calls a model adds a usage line (`usage_events`) and, mostly, a history
entry (`piece_events`). Every `ai` answer from a model run also carries `cost_usd` and `model`. Unless stated, the role needed is
`member` of the company. A missing piece or section answers 404 ("Piece not found." / "Section not found.").

### ai

| Task | Needs | Optional | Answers | Writes |
|---|---|---|---|---|
| `consolidate` | `document_id` | | `proposal` | `document_proposals` (a pending proposal; inputs are not marked merged) |
| `extract_cards` | `company_id`, `text` (200 to 400,000 chars) | `source_who`, `source_where`, `source_date` | `cards` (drafts, not saved) | nothing |
| `contract_suggest` | `piece_id`; the contract conversation switched on | `message`, `retry`, `web` | `message` (the AI's reply row) | `thread_messages` |
| `prompts` | `company_id` | | `prompts` (the catalog, with company overrides) | nothing; no model, no cost, no lock |
| `ask` | `company_id`, `question` (up to 1,500 chars; not needed for an estimate) | | `message` (with `covered`, `sources`) | `ask_messages` |
| `memory_check` | `piece_id`, written text | | `result` (`checked_at`, `flags`, `compared`) | `pieces.memory_check` |
| `alignment_check` | `piece_id`; outline mode free or fixed; at least one section; outline not confirmed | | `alignment` (`checked_at`, `verdict`, `core_question`, `problems`, `skipped`, `basis`) | `pieces.outline_alignment` |
| `outline_suggest` | `piece_id`; outline mode free or fixed; stage outline | `message`, `retry`, `web` | `message` | `threads`, `thread_messages` |
| `outline_build` | `piece_id`; outline mode free or fixed; stage outline, not confirmed | | `sections`: up to 12 in a free outline; in a fixed one, each heading the outline has (`id`, `heading`, `purpose`, `expectations`) | nothing |
| `beats_suggest` | `piece_id`; outline mode beats; stage outline | none | `beats` (`type`, `name`, `note`) | nothing |
| `section_brief` | `section_id`; brief step on; research done for the section | | `bullets` | nothing |
| `section_points` | `section_id`; outline mode not off; section not written | | `points` | `piece_sections` (points, brief, status), `research_items` (section copies) |
| `section_draft` | `section_id`; AI draft on; points or brief exist | | `text`, `replaced` | `piece_sections.ai_draft` (and `content` only if it was empty) |
| `section_revise` | `section_id`, `text` (up to 60,000), `feedback` (up to 4,000); AI draft on; section not written | `scope`, `excerpt` (needed when scope is not `section`; must appear once in `text`) | `reply`, `edits` (up to 10) | nothing |
| `section_voice` | `section_id`, `text`, `voice_id` (with a profile) | | `reply`, `edits` (up to 20) | nothing |
| `grammar_check` | `section_id`; grammar check on; text | `text` (else the saved content) | `suggestions` | `piece_sections.grammar_check` (only if the text is the saved content) |
| `fact_check` | `section_id`; fact check on; written content | | `checked_at`, `rev`, `flags` | `piece_sections.fact_check` |
| `prose_check` | `section_id`; Reads well check on; written content | | `checked_at`, `rev`, `flags` | `piece_sections.prose_check` |
| `contract_check` | `piece_id` (whole piece) or `section_id`; contract checks on; written text | `section_id` | `checked_at`, `rev`, `results` | `piece_sections.contract_check` or `pieces.final_check` |
| `seo_geo_check` | `piece_id`; `scope` `final`; written text | | `checked_at`, `checks`, `meta_title`, `meta_description` | `pieces.seo_geo_final` |
| `seo_fix` | `piece_id`; `scope` `final`; a saved check with fixable gaps | | `reply`, `edits` (up to 8) | nothing |
| `seo_fix_apply` | `section_id`, `where` (`replace`, `start`, `end`), `replacement`; piece not signed off | `original` (needed for `replace`), `check` | `content` | `piece_sections.content`; no model, takes the section lock |
| `section_revise_log` | `section_id` | `edits` (0 to 50) | `ok` | history entry only; no model |
| `image_prompts` | `piece_id`; piece not signed off; some written text | `format`, `only` | `format`, `variants`, `generated_at` | `pieces.image_prompts` |
| `learn_voice` | `piece_id`; something to learn from (edited drafts, a pasted final text, or writer messages) | | `rules` | nothing |
| `repurpose_plan` | `plan_id` (a draft plan; its pieces in the same company) | | `proposal` (`entries`, `not_translated`, `gaps`) | `repurpose_plans.proposal` |

### research

An `action` is needed. Any other value answers "Unknown action." Role `member`. `search` and `extract_source` take the research lock
unless the call is an estimate.

| Action | Needs | Optional | Answers | Writes |
|---|---|---|---|---|
| `library` | `source_id` | `in_library` (false removes) | `{ ok, in_library }`, and `saved_text` when it fetched the page | `sources` |
| `search` (piece) | `piece_id`; stage research | `mode` | `added`, `item_ids`, `searches`, `cost_usd`, `model` | `sources`, `research_items` |
| `search` (section) | `section_id` | `auto` (approves up to 6 findings), `mode` | the same; with `auto` when already done: `{ added: 0, item_ids: [], skipped: true }` | the same |
| `extract_source` | `piece_id` or `section_id`, and `source_id` (library) or `text` (200 to 300,000 chars) | `title`, `url`, `origin`, `published`, `mode` | `added`, `source_id`, `cost_usd`, `model`; other providers also `unverified` | `sources`, `research_items` |

An estimate of `search` answers `output_tokens: 4000`; of `extract_source`, `2500`. `search` needs an Anthropic or OpenAI key.

### publish, provider-keys, fetch-url, check-quotes

| Function and action | Role | Needs | Answers | Writes |
|---|---|---|---|---|
| `publish` `save_target` | editor | `company_id`, `site_url`, `username`, `app_password` | `{ ok, site_url }` | `publishing_targets`, `publishing_target_secrets` (encrypted) |
| `publish` `remove_target` | editor | `company_id` | `{ ok }` | `publishing_targets` |
| `publish` `wordpress_draft` | member | `piece_id`, `html`; the piece signed off; a connected site | `{ post_id, edit_url }` (`title`, `excerpt` optional) | a draft on the WordPress site; history entry `exported` |
| `provider-keys` `save` | editor | `company_id`, `provider`, `api_key` (not for `local`) | `{ ok, is_active }` | `provider_keys`, `provider_key_secrets` (encrypted) |
| `provider-keys` `activate` | editor | `company_id`, `provider`; a saved key | `{ ok }` | `provider_keys.is_active` |
| `provider-keys` `remove` | editor | `company_id`, `provider` | `{ ok }` | `provider_keys` |
| `provider-keys` `models` | editor | `company_id`, `provider`; a saved key | `{ models }` | nothing |
| `fetch-url` | member | `company_id`, `url` | success `{ ok: true, url, title, text, published }`; a page that cannot be read answers `{ ok: false, paste, reason }` with status 200 | nothing |
| `check-quotes` | member | `piece_id`, `items` (at most 20 research item ids), the piece not signed off; `seconds` (at most 40) optional | `{ results: [{ item, result, reason }] }`; `result` is `found`, `not_found`, `page_unread`, `not_checked` (no time, or more than 5 pages), `no_quote`, `other_way` (a card, a cited quote or one found in saved text) or `unknown` | `research_items.quote_status`, `quote_check`, `quote_checked_at`, through `save_quote_checks` |

`provider` is `anthropic`, `openai`, `gemini` or `local` (`local` also takes `base_url`).

## Answers

A good answer is HTTP 200 with a JSON body whose shape belongs to the task. Two things can be added to it:

- `warnings: [{ code, message, detail? }]`, when the step worked but left something undone (at most 5). Codes: `usage_not_recorded`,
  `history_not_saved`, `prompts_default_used`. The web app shows them in a notice. Only `prompts_default_used` can be fixed by running the
  step again.
- Nothing else is added. Readers must ignore fields they do not know.

A failed answer is a non-2xx status with `{ error, code, field?, ... }`:

- `error`: the text a writer reads. Always present, safe to show.
- `code`: a short fixed word to act on. Always present. Taken from the status unless the thrower names a more exact one.
- `field`: the request field that was wrong, for `invalid_input` from the request check.
- Other keys depend on the code (`unsaved` and `ref` below).

| code | Status | Meaning | What the caller should do |
|---|---|---|---|
| `invalid_input` | 400 | The request or its content is not acceptable | Show `error`; fix the input |
| `unauthorized` | 401 | Not signed in, or the session expired | Sign in again |
| `forbidden` | 403 | Not a member, or not an editor | Show `error` |
| `not_found` | 404 | The piece, document or item is not there or not visible | Reload the list |
| `method_not_allowed` | 405 | Not a POST | A bug in the caller |
| `conflict` | 409 | The default for a 409 that names no more exact code. Nothing sends it today (both 409s are `edit_locked`) | Reload and try again |
| `too_large` | 413 | The request body is over the cap | Send less |
| `model_failed` | 422 | The model declined, or its answer was cut off | Show `error`; rephrase or send less |
| `rate_limited` | 429 | Too many requests | Wait and try again |
| `server_error` | 500 | A fault nobody planned for. Carries `ref`, also in the log | Run again; quote `ref` if it repeats |
| `upstream_failed` | 502 | The AI provider or a site we call did not answer | Try again later |
| `edit_locked` | 409 | Someone else holds the lock (before the step, nothing was spent), or took it over while the step ran (then it carries `unsaved`) | Show `error`; offer the unsaved result |
| `unknown_task` | 400 | The `task` is not known to this version | Reload the page |

When no answer comes back at all (offline, a redeploy, a timeout), `callFunction` throws a `CallError` with code `unreachable`.
That code is made in the browser; the server never sends it.

The MCP server (`mcp-server`) answers over MCP, not this format: a failed tool call is a text result with `isError`, and its HTTP layer
uses JSON-RPC errors (`{ code: -32000, message }`) for protocol faults and `{ error, code }` for a plain `404`.

## Changing a task (version and notice rule)

The web app and the functions are deployed separately, and a browser tab can stay open for days on an old web build. So the functions
must keep working for an old page for a while.

- **Safe, no notice needed**: adding a task, adding an optional request field, adding a field to an answer, adding a warning code,
  adding an error code (callers must treat an unknown code as its status).
- **Not safe on its own**: renaming or removing a task or action, removing or renaming a request field, making an optional field
  required, changing what an existing field means, changing the shape of an existing answer.
- **How to make an unsafe change**: (1) deploy the function so it accepts both the old and the new form; (2) deploy the web app that uses
  the new form; (3) remove the old form in a later release, at least 7 days after step 2, and note the removal in the pull request.
- **If an old page still calls a removed task**, the `ai` function answers `unknown_task` with the text "This version of Writ doesn't
  know that step. Reload the page to get the latest version, then try again." Do not change that text or code, because it is what a stale
  tab relies on.
- There is no version number in the requests. Tasks are the unit of change; the rule above is the compatibility promise.
- Update this page, `schemas.ts` and the tests in the same pull request as the change.
