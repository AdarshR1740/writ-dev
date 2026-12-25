# Writ: Prompt inventory

> **Old name.** The UI step called "Scope" was first called the "reader contract". Older text, code identifiers (`contract_suggest`, `confirm_contract`) and prompts still say "contract". It means the same thing.

Every prompt in Writ, in pipeline order: where it lives, which context blocks it
receives, which model tier runs it, and what changed in the review pass. Use this to
check that each step we discussed has a default prompt.

The model tiers are `extract`, `research`, `reason` and `write`. Each company's
provider picks the actual model per tier; see `_shared/models.ts`.

In the app, **Prompts** (sidebar, under AI provider & models) lists every prompt below with where it runs, its
model tier and the context it receives. Editors can change any of them for their company; anyone can read them.
A company's version is stored in `prompt_overrides` (one row per prompt key) and every task asks for its prompt
through `promptSet(companyId)`, which returns the company's version or the built-in one. "Reset to Writ's
version" deletes the row. The `ai` function's `prompts` task builds the list from
`supabase/functions/ai/catalog.ts`, using the same constants the tasks run on.

Adding a prompt: define it, give it a key in `catalog.ts`, and read it in the task with `prompts(key, builtIn)`.

What can't be edited: parts Writ adds after the prompt because code depends on their exact shape (the research
output format the parser reads, the note added when a format switches parts of a step off). Structured tasks
return JSON checked against a schema, so editing their wording can't break the result's shape. Placeholders
such as `{SEARCHES}`, `{SERP}` and `{FORMAT}` are filled in at run time; the editor warns if one is removed.
Prompt edits are not yet recorded in a piece's editorial record.

## How prompts are written

Every prompt is built for small, low-reasoning models such as Haiku as well as large ones. Each follows the
same layout: **ROLE**, **WHAT YOU RECEIVE** (each context block named), **STEPS** (numbered, in the order to
work), **RULES**, and **OUTPUT** (every field named and explained). Where a model tends to get it wrong, the
prompt shows a short good/bad example. Examples are marked as shape-only so they aren't copied into answers.

Web search prompts also state the subject outright (the piece's topic and primary keyword) in both the system
and user message, require every query to contain the subject's words, and tell the model to report fewer
findings rather than pad with off-topic ones. The reader's ICP is given only for judging relevance, never as
something to search for.

## A. Prompts teams run in their own AI tool (house file)

These live in `web/src/lib/sections.ts` and appear as "Get this from your AI tool" in each section.

| Step | Prompt | Review changes |
|---|---|---|
| ICP | `DOC_SECTIONS[icp].prompt` | Now also asks for the questions the ICP searches for, which feed SEO intent. |
| Positioning | `DOC_SECTIONS[positioning].prompt` | No change. |
| Other strategy notes | `DOC_SECTIONS[strategy_notes].prompt` | No change. |
| Core voice | `DOC_SECTIONS[core_voice].prompt` | Now names generic AI phrasing to ban ("delve", "it's not just X, it's Y"). |
| Visual style | `DOC_SECTIONS[visual_style].prompt` | **New:** instructions for image generation style. |
| Format profile | `FORMAT_PROMPT(name)` | No change. |
| Insight cards, run once per call transcript | `INSIGHT_PROMPT` | The answer is now one line of JSON, so a spreadsheet column imports one array per row. |
| Proprietary data | `DATA_PROMPT` | Now skips figures with no clear source or period. |

## B. Server prompts, in pipeline order

The `ai` tasks live in `supabase/functions/ai/`. Research lives in `supabase/functions/research/index.ts`.

| # | Step | Task / prompt | Context blocks | Tier | Review changes |
|---|---|---|---|---|---|
| 1 | House file merge | `consolidate` / `consolidateSystem(kind)` | Current document plus new sources | write (format profiles: reason) | Format profiles now quote one or two real openings from the examples. |
| 2 | Insight extraction in the app | `extract_cards` / `EXTRACT_SYSTEM` | The transcript only | extract | No change. It matches the external prompt. |
| 3 | Scope | `contract_suggest` / `CONTRACT_SYSTEM` | Brief, contract, ICP, positioning, strategy notes, thread | reason | Reads the intent from the primary keyword (adds "X vs Y"), and notes that research may revise the contract. |
| 4 | Piece research | `research.search` / `SEARCH_SYSTEM` (Anthropic) or `SEARCH_SYSTEM_QUOTED` (OpenAI) | Brief, contract, ICP | research | **New:** a search-landscape pass (intent, what ranking pages cover and skip, questions people ask), tagged `[serp]`. This is §13.7: SEO feeds research, not scoring. |
| 5 | Section research | Same as #4, with a section prompt ("deeper, not wider") | Brief, contract, outline, section | research | No change. |
| 6 | Findings from your own sources | `research.extract_source` / `EXTRACT_SYSTEM` (Anthropic citations) or `EXTRACT_SYSTEM_QUOTED` (others) | Brief, contract, (section), the source | research | **New:** a quoted variant for non-Anthropic providers. The server checks each quote against the source text. |
| 8 | Outline | `outline_suggest` / `OUTLINE_SYSTEM`, `outline_build` / `OUTLINE_BUILD_SYSTEM`, both with `OUTLINE_DIRECTION_NOTE` | Brief, contract, approved research, search findings as background, core voice, format profile, voice memory; the thread (`outline_suggest`) or the headings of a fixed template (`outline_build`) | reason | Asks for one line of direction for each section: no layout, length or finished wording. Receives the voice for headings and structure. The company's rules win (decision 26). |
| 8b | Outline alignment check | `alignment_check` / `ALIGNMENT_SYSTEM` | Title, topic, keyword, goal, audience, core question, scope points, outline with linked points | reason | **New:** whether the outline fits the idea and answers the core question. Advice only. |
| 10 | Section brief | `section_brief` / `BRIEF_SYSTEM` | Section, outline, section research | reason | Now opens with an `answer:` bullet (answer-first for readers and AI answer engines). |
| 11 | AI draft (secondary) | `section_draft` / `DRAFT_SYSTEM` | Section, outline, section research, core voice, format profile, voice memory, brief | write | Opens with the `answer:` point and names the source of each figure in the text. |
| 12 | Image prompts | `image_prompts` / `IMAGE_PROMPTS_SYSTEM` | Brief, contract, visual style, caption | write | **New:** 3 tool-neutral image prompt variations (literal, metaphor, graphic) for image generators. |
| 13 | Grammar check | `grammar_check` / `GRAMMAR_SYSTEM` | The text only | extract | No change. |
| 13b | Reads well check | `prose_check` / `PROSE_SYSTEM` | Talking points or brief, research, core voice, format profile, voice memory, the written section | reason | Flags clipped lines, copied notes, points with no reason and missing links. No score. |
| 14 | Fact check | `fact_check` / `FACT_SYSTEM` | Section research, the written section | reason | No change. |
| 15 | Contract check (section and final) | `contract_check` / `CONTRACT_CHECK_SYSTEM` | Expectations owed, the text | reason | No change. |
| 16 | SEO & GEO check, final | `seo_geo_check` (scope `final`) / `SEO_GEO_BASE` + `SEO_GEO_CHECKS` | Brief, contract, approved `[serp]` items, the full piece | reason | **New**, and it also writes a meta title and description. |
| 17 | Voice learning | `learn_voice` / `LEARN_SYSTEM` | Core voice, voice memory, AI drafts vs. kept text, published vs. assembled, writer messages | reason | No change. |

## B2. Prompt variants that follow the format's recipe (§19)

| Variant | Where | When |
|---|---|---|
| `CONTRACT_LITE` | `ai/prompts.ts` | The contract is "lite": one point, at most 2 expectations (also enforced in `confirm_contract`). |
| `DRAFT_FORM_NOTE`, `POINTS_NO_PLAN_NOTE` | `ai/writing/section.ts` | The section has no saved content plan: the AI chooses the form that suits the content, and the talking points are one list. Not for the opening of a section with sub-headings. `DRAFT_FORM_NOTE` is also left out for one-section pieces. |
| `OUTLINE_BUILD_TEMPLATE_NOTE`, `OUTLINE_TEMPLATE_CHAT_NOTE` | `ai/writing/outline.ts` | The format has a fixed template: its headings stay as they are. |
| `BRIEF_SHORT` | `ai/writing/section.ts` | The outline is off: single-section brief built as hook / answer / proof / close, from piece research. |
| `searchSystem(withSerp, quoted)` | `research/index.ts` | The search landscape is included only when `research.serp` is on. The search count comes from `research.max_searches`. |
| SEO/GEO areas | `ai/writing/seo.ts` | Only the SEO or GEO checks the recipe enables are requested and kept. |

Every AI task also refuses to run when its step is switched off in the piece's
recipe (`requireStep`), so a switched-off step can't be called through the API.

## B3. Repurposing

| Task / prompt | Context blocks | Tier |
|---|---|---|
| `repurpose_plan` / `REPURPOSE_BASE` + `REPURPOSE_SHAPES[split \| adapt \| combine]` (`ai/writing/repurpose.ts`) | Each source piece's sections and approved research (numbered across sources), the target format (outline mode, contract mode, style profile), the specific requirements | reason |

The plan only proposes. The writer edits the entries, sections and carried items, and `create_from_plan` then creates the pieces.

## C. SEO and GEO: the checks and how they changed

Based on common SEO and GEO guidelines and outline rules:

- **Title:** primary keyword near the start, about 60 characters or fewer.
- **Meta description:** 140–155 characters.
- **Headings:** descriptive, entity-specific, never generic placeholders ("Introduction", "Conclusion").
- **Answer first:** the core answer in the opening, roughly the first 150 words.
- **Answer capsules:** standalone answers of about 40–60 words after key headings.
- **Named entities and attribution:** real companies, products and standards named; figures say where they come from.
- **Structure:** tables for comparisons, numbered steps for procedures.
- **Internal links:** linking opportunities, with suggested anchor text.

Changed to fit Writ's decisions (§13):

- **No score, no "mandatory" rewriting pass.** Writ returns a checklist for the finished piece (fine / improve / n/a) with evidence and a fix, and the writer decides.
- **No keyword density, repetition or term quotas.**
- **Intent and coverage come from approved search-landscape research,** not from invented SERP data (pain point #2).
- **Added a first-party check:** the company's own insight is what AI answer engines can't find elsewhere (§13.2, §15).

## D. Providers and research quotes

| Provider | Default models (extract / research / reason / write) | Web search | How research quotes are obtained |
|---|---|---|---|
| Anthropic (Claude) | `claude-haiku-5-5` / `claude-sonnet-5-5` / `claude-sonnet-5-5` / `claude-opus-5-5` | Yes | The citation API returns the passage (`cited`). |
| OpenAI (ChatGPT) | `gpt-5-nano` / `gpt-5-mini` / `gpt-5-mini` / `gpt-5` | Yes (Responses API) | The model quotes the passage; the server fetches the page and checks it (`verified` / `unverified`). |
| Google (Gemini) | none (set per task) | No | Quotes from your own sources are checked against the source text. |
| Local (OpenAI-compatible) | none (set per task) | No | Quotes from your own sources are checked against the source text. |

The OpenAI default model IDs and prices come from OpenAI's model pages, as seen during the build. Check them against your account, and override them in AI settings if you prefer newer models.

## E. Memory and Ask Writ (`supabase/functions/ai/memory.ts`)

Both receive numbered passages from `search_material` (the company's own material) and nothing else.

### E1. Ask Writ (task `ask`, reasoning model)
Output: `answer`, `covered` (yes/partly/no), `cited`. The server keeps only citations that point at a real
passage, renumbers them in order of use, and answers without a model call when nothing matches.

```
You are Writ's assistant for one company. You answer questions using ONLY
the numbered passages, which come from the company's own material: its finished
pieces, insight and data cards, house file (customer profile, positioning, voice)
and approved research.

Rules:
- Every statement in your answer must come from the passages. Cite each one with
  its passage number in square brackets, like [2] or [1][4].
- If the passages don't answer the question, or only partly, say so plainly in
  the first sentence. Then say where the answer would belong (for example "add it
  as an insight card" or "it isn't in the house file yet"). Never fill gaps with
  general knowledge, and never guess.
- Be brief and specific: a few sentences or a short list. Quote exact figures.
- You help people find and reuse what they already know. You don't write or
  rewrite content; if asked to, explain that writing happens in a piece, and
  offer the relevant passages instead.
- Earlier turns are context for follow-up questions; answer the latest question.
```

### E2. Against what you've published (task `memory_check`, reasoning model)
Output: `flags` of `contradiction` / `repeat` / `link`, each with the exact sentence, a passage number and a note.
The server drops flags pointing at no passage and marks sentences not found word for word in the piece.

```
You compare a new piece of B2B content with what the same company has
already published, shown as numbered passages from earlier finished pieces and
their approved research. Flag only what an editor would want to know before
publishing:

- "contradiction": the new piece states a fact, figure or position that conflicts
  with an earlier piece (for example a different number for the same statistic,
  or the opposite recommendation). The most important kind.
- "repeat": the new piece makes the same argument, uses the same story or example,
  or leads with the same angle as an earlier piece, so readers who saw that one
  get little new.
- "link": an earlier piece covers a point the new piece mentions in passing, so
  linking to it would help the reader.

For each flag give the exact sentence from the new piece (copied word for word),
the passage number it relates to, and one short note saying what the editor
should check or do. Flag nothing that is merely on the same topic. Fewer, better
flags; an empty list is a fine answer. No scores.
```
