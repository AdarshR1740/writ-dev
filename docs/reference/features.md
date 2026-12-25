# Writ: what it does

This is the feature reference. For how to run, test and deploy, see the [README](../../README.md). For why each choice was made, see [decisions](../decisions/README.md).


## The flow

1. **Brief.**
2. **Scope.** Written by the writer, with AI suggestions in a conversation.
3. **Piece research.** Web search with quoted passages, then a review step.
4. **Outline.** One line of direction for each section, linked to the scope points it
   covers. An optional check says whether it still matches the idea.
5. **Each section, in four steps:**
   1. Research.
   2. Review.
   3. A bullet-point brief: fragments only, each fact linked to its source.
   4. Writing by hand.
6. **Checks while writing:** grammar, facts against your approved research, and the
   section's scope expectations.
7. **Final scope check, then sign-off,** with a summary of how the piece was
   made, an optional disclosure line, and an audit export.
8. **Learn from the piece.** Voice rules learned from your edits, the final version you
   paste back, and your messages. You choose which rules to keep.

## House file, teams and AI keys

This is what the writing pipeline draws on.

- **Accounts, companies and teams.** Each company is an isolated system. People join
  with an invite link, as an editor or a member. A person can belong to several
  companies, which covers the agency case.
- **AI provider keys.** Keys are checked with the provider, then encrypted on the
  server and never sent back to the browser. A company can store keys for Anthropic,
  OpenAI and Gemini, with one active at a time. Each task type routes to a default
  model, and editors can override the model per task. Every run is logged with its
  tokens and cost.
- **House file.** ICP, positioning, other strategy notes, core voice, and one style
  profile per format. Each one is a context document built from raw material: pasted
  text, uploaded files (.txt, .md, .docx, .pdf) or fetched URLs. AI merges new
  material into the document as a proposal. You review it as a redline, then accept,
  edit or reject it. A proposal made before a hand edit can't overwrite that edit.
- **Insight and proprietary-data cards.** Add cards by importing CSV, JSON or a
  spreadsheet column, by extracting them from a transcript (you review before
  anything is saved), or by hand. Each card is marked public or internal. Every
  section includes a prompt you can run in your own AI tool.

## Pieces, scope and research

- **Pieces.** Start one with a brief: working title, the primary keyword you bring
  from your keyword tool, format, topic, goal, and whether section research happens
  one section at a time or all up front.
- **Scope.** The writer owns it. The AI suggests in a conversation thread
  that is kept for traceability, and "Use this suggestion" copies its proposal in.
  Confirming needs a core question and at least one expectation. Editing the scope
  later reopens it.
- **Piece research.**
  - Web search through Claude's web search tool, across original research, official
    sources, practitioners, critical views and data, guided by the scope.
  - Every item shows the exact passage the API cited (`cited_text`), never a quote the
    model wrote. Sources you add by URL or paste use document citations the same way.
  - Your own insight cards are suggested by topic, and so are library sources.
  - Review is mandatory: approve, reject or edit each item. The keys `j`/`k`/`a`/`r`/`u`
    also work. The outline unlocks only when every item is decided and at least one is
    approved.
  - "Add source to library" keeps a source and its saved text for later pieces.
- **Editorial record.** Every decision (scope confirmed, item approved or rejected,
  sources added) is written to `piece_events`.
- **Wiring.** The scope stage receives the brief, ICP, positioning and strategy
  notes. Research receives the brief, scope and ICP. Neither stage receives voice
  or memory.

**Providers.** Each company stores keys for several providers and makes one active. All
prompts are listed in `docs/prompts.md`.

| Provider | Default models | Web search | Research quotes |
|---|---|---|---|
| Anthropic (Claude) | Haiku 5.5 / Sonnet 5.5 / Opus 5.5 | Yes ($0.01 per search, included in estimates) | Exact passages from Claude's citation API |
| OpenAI (ChatGPT) | GPT-5 nano / mini / GPT-5 | Yes (search fees aren't included in estimates) | The model quotes the passage; the server fetches the page and marks the quote checked, or "not found, check before approving" |
| Google (Gemini) | None, so set a model per task | No | Quotes from your own sources are checked against the source text |
| Local model (Ollama, LM Studio, vLLM) | None, so set your installed model names | No | Quotes from your own sources are checked against the source text |

A local model must be reachable from Supabase's servers over the internet, for example
through a tunnel such as Cloudflare Tunnel or ngrok. `localhost` won't work. Enter the
OpenAI-compatible base URL, ending in `/v1`, plus a key if your server needs one.

## Outline, sections, writing, sign-off, voice memory

- **Outline.** The writer agrees where the piece goes, section by section. Each section is
  one line: a number, a heading, one line of direction (what it does for the reader), and
  the scope points it covers. What a section contains is decided when it is written.
  - "Create outline" plans it from the scope and the approved research, with Undo. "Ask AI"
    changes it in a conversation. "Create again" removes saved content plans. Or the writer builds it by hand: edit in place, drag, or
    use the row menu.
  - A format with a fixed template (case study, webinar, scripts, carousels, threads)
    starts from its headings. "Create outline" writes directions for them and never
    changes them. "Ask AI" changes one only when the writer asks.
  - A bar at the bottom shows how many scope points are covered, and lets the writer add a
    missing one to a section. A missing point never blocks confirming.
  - The title and keyword can be changed in the page header until the outline is confirmed.
- **Alignment check.** Says whether the outline still matches the idea and answers the core
  question, with at most 6 problems, each about one section. The writer runs it. It only advises, and it
  says when it is out of date. It does not judge search, wording, layout or length.
- **Beats (posts).** A post has no sections. Its Outline step is a short ordered list of
  beats (Hook, Point, Proof, Close to start with), each a name and one line. AI can
  suggest them, with Undo. The post is one text with no headings, and the beats never
  appear in it. See `docs/specs/post-beats.md`.
- **Section research.** One section at a time, or every section up front (chosen per
  piece in the brief).
  - *One at a time:* a section's research waits until the earlier sections are written.
  - *Up front:* no briefs until every section's research is reviewed.
  - Approved piece-level items can be reused without a second review.
- **Section brief.** Crisp "label: content" bullets, each fact linked to its approved
  item. You edit, then confirm.
- **Writing.** Writing by hand is the default, with autosave.
  - A list at the left shows how far each section is, and what is still to look at. It
    folds to a strip. After "Mark section written", the next unwritten section opens.
  - **Points and sources** open beside the text, or under it on a narrow page.
  - The checks are one card under the text. **Run all** runs those that are not up to
    date, one after another. Each check can also run alone.
  - What a check finds is underlined in the text. "Show in text" goes there. An ignored
    fact or "Reads well" flag stays hidden until that check runs again.
  - **Grammar check:** spelling, grammar and punctuation only. Each suggestion can be
    accepted or ignored.
  - **Fact check:** flags claims that aren't supported, or don't match, the approved
    items. Each can be ignored.
  - **Reads well check:** finds passages that read like planning notes (clipped lines,
    copied notes, points with no reason, missing links). Each can be accepted or
    ignored. No score.
  - **Section scope check:** met / partly / missing, with evidence. No score.
  - **"Draft with AI"** is tucked away. A section drafted that way is recorded as
    `ai_then_writer`.
- **Sign-off.**
  - The full piece, and a final scope check.
  - An optional pasted final version.
  - Sign-off by a named person (an editor is required when the company turns on
    "editorial record" in Team).
  - A provenance summary built from the records.
  - The company's disclosure line.
  - An audit-trail export in JSON.
- **Voice memory.** An editable list of rules, learned or added by hand. Only AI drafting
  reads it.

## Workflows per format (recipes)

Each format has a **workflow recipe**. Every step can be switched on or off, and so can
the parts inside it. Editors change recipes on the format's **Workflow** tab. The six
templates are presets:

| Template | Scope | Research | Outline | Checks | Sign-off |
|---|---|---|---|---|---|
| Long-form blog | Full | Web plus search landscape, reviewed | Free | Grammar, fact, scope, SEO, GEO | Named |
| Thought leadership blog | Full | Same | Free | Same, minus SEO | Named |
| Case study | Full | Internal: cards, library, your own sources | Fixed: challenge, approach, result, quote | All, plus customer approval | Editor |
| Thought leadership LinkedIn post | Full (AI proposes 1 to 3 points) | Light web (3 searches) | Beats | Grammar, fact, scope | Named |
| Promotional social | Full (AI proposes 1 to 3 points) | Your own sources (offer facts) | Beats | Grammar, fact, scope | Named |
| Short-form social | Full (AI proposes 1 to 3 points) | Insight cards | Beats | Grammar, fact, scope | Named |

- **Dependencies are enforced.** The editor shows why a setting can't be saved.
- **Review and sign-off can be switched off.** Editors can turn off research review
  and the named sign-off. The provenance summary then says so plainly.
- **Recipes are snapshotted.** A piece keeps the recipe it started with.

## History, revisions and repurposing

- **IDs and versions.** Every piece has a readable ID (for example `NL-0042`) and a
  version number. The **History** page lists every piece with its versions, where it
  came from and what was made from it. Any two versions can be compared as a redline.
- **Review schedule.** Finished pieces get a review date (set the interval under
  Team). Due pieces show under History → Review due, where they can be confirmed as
  "still accurate" or revised.
- **Revise.** Any finished version can be revised. The old version is tagged
  "Revised" and linked to the new one. You choose the original or the current
  workflow, and which approved research carries over. Text, outline and scope come
  across to edit.
- **Repurpose.** There are three shapes, each with a "specific requirements" field.
  Each is a planning step in front of the target format's normal workflow, and carried
  research stays approved.

  | Shape | What happens |
  |---|---|
  | Split | One piece becomes several. AI proposes key points, each with its angle and research. |
  | Adapt | One piece becomes one in a new medium. The source is mapped onto the target's structure, and what doesn't translate is flagged. |
  | Combine | Several pieces become one. Themes become sections, and gaps are flagged for new research. |

- **More templates.** Instagram caption and carousel, LinkedIn carousel, X thread,
  short and long video scripts, newsletter, and webinar or talk outline.

## Memory across pieces, and Ask Writ

Both answer only from the company's own material, found by one database search
(`search_material`): finished pieces (current versions, by paragraph), insight and data cards, the house
file, approved research and library sources. Every answer or flag points back to a passage you can open.

- **Against what you've published** (sign-off page): compares the piece with earlier finished pieces and
  their research. It flags contradictions (a different figure for the same statistic, an opposite position),
  repeated angles or stories, and earlier pieces worth linking to. Each flag quotes the sentence and the earlier
  passage; a sentence the model didn't copy word for word is marked for you to check. Earlier versions of the same
  piece don't count. No scores.
- **Ask Writ** (sidebar, or "Ask" on phones): questions like "what have we said about pricing?" or "which figures
  have we published?". Answers cite numbered sources; when your material doesn't cover something, Writ says so
  and where it would belong, instead of guessing. If nothing matches, it answers without a model call. It doesn't
  write or rewrite content. The conversation is private to each person and can be cleared. The panel shows the
  cost of a question once, instead of asking before each one; the monthly budget still applies.

Search is keyword-based (Postgres full-text search, words OR-ed and ranked), not meaning-based, so it finds
"pricing" but not "what we charge". Meaning-based search (pgvector) is the next step if that proves limiting.

## Export and spending

**Export.** A finished piece has an Export panel on its sign-off page:

- **Copy formatted**: headings, lists and links survive a paste into Google Docs, WordPress, Webflow or any editor.
- **Word (.docx)**: opens in Word; upload it to Google Drive to edit it as a Google Doc.
- **HTML** (with the meta title and description from the SEO check) and **Markdown**.
- **WordPress**: an editor connects the site once in Team & settings with an application password, which is
  checked, encrypted and never shown again. Any member can then send a finished piece as a draft post. The `publish`
  function only calls public https addresses and doesn't follow redirects.
- Optional sources list and disclosure line. Every export is recorded in the piece's history.

**Spending.** Under AI provider & models, editors set a monthly budget (USD, calendar month in UTC), a warning
level, and optionally a hard limit that stops AI runs once the budget is used up. Every cost check shows where the
month stands and warns before a run that would cross the budget. The Write page shows a notice past the warning
level. Usage is broken down by piece. Costs are Writ's estimates from token counts; runs on models without a known
price don't count towards the budget.

## Known limits

- The OpenAI, Gemini and local adapters follow each provider's REST structured-output
  format, but haven't been run against the real APIs. Local models need
  OpenAI-compatible `json_schema` structured output, which recent Ollama and LM Studio
  provide.
- Model prices exist for the Claude defaults, GPT-5 nano and GPT-5 mini. Other models
  record tokens but no cost.
- Invites produce a link to copy. No email is sent.
- Card and library suggestions match on words in the title, keyword and tags. There is no relevance search yet.
- On the free tier, the project pauses after 7 days of inactivity.
- A web search run (up to 6 searches) can take a minute or more. If it hits the Edge
  Function time limit on your plan, lower `MAX_SEARCHES` in
  `supabase/functions/research/index.ts`.
- What is verified, and how: every migration applies to a fresh database in the `database` CI job, and the pgTAP tests there check
  row level security, edit locks, stage changes and the sign-off rule. The Edge Functions are tested against fake providers and a fake
  database (see Checks), and were deployed to a hosted Supabase project. No automated test calls a real model API, so a change on a
  provider's side shows up only when someone runs a step.
- Edit patterns from draft-vs-final edits are learned only when you run "Learn from this
  piece". Nothing learns in the background.
