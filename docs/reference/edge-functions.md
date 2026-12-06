# Edge function contract

What the web app (and anything else) can rely on when it calls Writ's edge functions. The code is the authority: the request fields are in
`supabase/functions/_shared/schemas.ts`, the error format in `_shared/errors.ts`, the warnings in `_shared/warnings.ts`, the locks in
`_shared/call-locks.ts`. This page says what they promise. Update it in the same change as any of them.

## How to call

- Five functions, each one `POST` with a JSON body and a signed-in user's token: `ai`, `research`, `publish`, `provider-keys`, `fetch-url`.
- The web app calls them only through `callFunction(name, body)` (`web/src/lib/supabase.ts`). It adds `client`, the id of the browser tab.
- Fields a function does not list are dropped. Every field is optional in the schema; the function checks the ones it needs.
- Text fields have length caps. Over the cap gives `too_large` (413) or `invalid_input` (400) before any work starts.

## Functions and their actions

| Function | Choose the step with | Values |
|---|---|---|
| `ai` | `task` (required) | see "ai tasks" below |
| `research` | `action` (optional) | `library`, `search`, `extract_source`; none means run the research step |
| `publish` | `action` | `save_target`, `remove_target`, `wordpress_draft` |
| `provider-keys` | `action` | `save`, `activate`, `remove`, `models` |
| `fetch-url` | none | takes `company_id` and `url`, returns the page text |

`ai` and `research` also take `mode: "estimate"`. An estimate calls no model and writes nothing. It answers
`{ model, input_tokens, output_tokens, cost_usd, month_spent, month_budget, budget_hard_limit, month_after }`.

## Request fields

`ai` reads these (all optional except `task`): `task`, `mode`, `client`, `company_id`, `piece_id`, `section_id`, `document_id`, `plan_id`,
`voice_id`, `question`, `message`, `text`, `feedback`, `excerpt`, `source_who`, `source_where`, `source_date`, `scope`
(`selection`, `part`, `section`, `outline`, `final`), `retry`, `web`, `include_gaps`, `only_missing`, `edits`, `where`, `original`,
`replacement`, `check`, `format` (`1:1`, `4:5`), `only` (`literal`, `metaphor`, `graphic`). Which of them a task needs is checked in that
task's `prepare…` function in `supabase/functions/ai/`; a missing one gives `invalid_input` naming the field.
The other functions' fields are in `schemas.ts` (`researchBody`, `publishBody`, `providerKeysBody`, `fetchUrlBody`).

## ai tasks

Tasks that call a model: `consolidate`, `extract_cards`, `contract_suggest`, `analysis`, `analysis_fix`, `analysis_verify`,
`seo_geo_verify`, `seo_geo_check`, `seo_fix`, `outline_suggest`, `outline_build`, `outline_structure`, `section_brief`,
`section_points`, `section_draft`, `section_revise`, `section_voice`, `image_prompts`, `grammar_check`, `fact_check`, `contract_check`,
`learn_voice`, `repurpose_plan`, `ask`, `memory_check`.

Tasks that call no model and cost nothing: `prompts` (lists every prompt), `seo_fix_apply` (applies one accepted edit),
`section_revise_log` (records accepted revisions).

Tasks that write take the edit lock first, as the person asking, from their tab, before spending anything on the AI (`aiLockPlan`):

| Task | Lock taken |
|---|---|
| `analysis`, `analysis_verify`, `seo_geo_verify` | outline |
| `seo_geo_check` | final when `scope` is `final`, otherwise outline |
| `section_points` | the section, and research |
| `section_draft`, `grammar_check`, `fact_check`, `seo_fix_apply` | the section |
| `contract_check` | the section when `section_id` is given, otherwise final |

An estimate takes no lock. If someone else holds the lock, the call is refused with `edit_locked` and nothing is spent. If the lock was
taken over while the AI ran, the answer is `edit_locked` with the AI's result in `unsaved`, so the writer does not lose it.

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
