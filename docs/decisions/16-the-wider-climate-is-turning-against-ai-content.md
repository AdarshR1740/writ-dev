# §16. Pain point #6: the wider climate is turning against AI content

### 16.1 What's changing
- **Readers.**
  - In a 2026 survey, 91% of consumers expect brands to disclose AI use. Only 7% say visible AI content raises their trust, while 31% say it lowers it.
  - Research adds a nuance: content labelled "AI-assisted" is trusted much more than content labelled "fully AI-generated", and misleading readers about AI use damages trust over time.
  - Disclosure helps, but on its own it doesn't win over sceptical audiences.
- **Platforms.**
  - LinkedIn added a "seems like AI slop" flag (about 1M reports, as reported) and dropped its own AI writer.
  - Flagged posts reportedly lose reach. LinkedIn hasn't published any penalty figures.
  - Commentators agree that the trigger is generic, empty output, not AI use itself.
- **Regulation.**
  - The transparency rule in Article 50 of the EU AI Act has applied since **2 August 2026**.
  - AI-generated text published to inform the public on matters of public interest (for example health, finance, legal or politics) must be disclosed.
  - **Exemption:** no label is needed when the text has had genuine human review or editorial control, and a named person or company holds editorial responsibility. Light edits or spell-checks don't qualify.
  - Law firms advise keeping a documented process: AI draft, then substantial review, then sign-off by a named person.
  - These sources are mostly law-firm alerts and blogs. Treat this as direction, not legal advice.

### 16.2 How earlier decisions already answer it
- #1–#5 make the tool produce what the climate rewards: first-party insight, reviewed facts, real expertise, and human approval at every stage.
- What was missing is **showing** that work, and keeping the writing itself in human hands.

### 16.3 Decision: positioning (user decision)
- **"Expert-owned, AI-assisted."** AI does the legwork. The company's experts own the substance, the writing and the sign-off.
- This positioning guides both the marketing and the wording inside the product.

### 16.4 Decision: section brief, then manual writing (user decision)
- **The new step.** Within each section:
  1. section research
  2. review gate (the writer confirms sources and data points)
  3. **section brief**
  4. draft
- **What the AI uses to write the brief** (everything gathered so far):
  - the approved items for that section
  - the reader-contract expectations the section owes (§13)
  - the analysis step: tensions, consensus vs. company insight, and gaps (§15.4)
  - the outline
- **What it is:** bullet points for what the section should contain, which work as an outline for the sub-section. The writer then **writes the section manually from these bullets**, rather than relying on AI-generated prose.
- **Bullet rules (user constraint).** Keep them crisp, short and as simple as possible. Elaborate sentences would influence the writer's style, and the draft could end up flagged as AI-generated.
  - Fragments and keywords only. No full sentences, transitions, adjectives or quotable phrasing.
  - One idea per bullet, in a sensible order.
  - Every bullet that rests on a fact links to its research item or card.
  - Example, from a section on digital twins:
    - `what: virtual replica of network → [item 4]`
    - `use: disruption sims; inventory planning`
    - `adopter: Unilever, 2023 → [item 7]`
    - `limit: data integration cost → [item 9]`
    - `our view: calls say SMEs stall at data prep → [card 12]`
- **AI drafting: manual by default (user decision).**
  - Writing manually from the brief is the default.
  - Letting the AI draft from the brief remains a secondary option. When it's used, the drafting wiring from §5 applies.
  - The editorial record (§16.6) notes which sections were written by a person and which were drafted by the AI.
- **Benefits.**
  - Human-typed text is the strongest voice signal for learning (§7).
  - The contract check (§13.6) still runs after each section, whoever wrote it.

### 16.5 Decision: AI help while the writer writes (user decisions)
- **Contract check.** The existing met / partly met / missing check after each section.
- **Fact check against items.** Flags numbers or claims in the writer's text that don't match an approved research item or card.
- **Ask in the thread.** The writer can ask questions in the section's chat, for example "what exactly did item 7 say?"
- **Grammar check.** Only the kind of corrections a conventional Grammarly-style plugin suggests: spelling, grammar and punctuation. No elaborate changes to the text and no full editing.
- **No rewriting, on by default.** The AI never rewrites the writer's sentences. A setting can turn this protection off.

### 16.6 Decision: editorial record and transparency outputs (user decisions)
- **The editorial record is optional, per company.** A company switches it on when needed, for example for EU audiences or regulated topics. It records:
  - who approved the research items, and when (§12.5)
  - the confirmed scope (§13.5)
  - each section, and whether a person wrote it or the AI drafted it
  - the final sign-off by a named editor

  The chat threads supply the reasoning behind these decisions.
- **Transparency outputs (all three adopted):**
  - **Provenance summary.** Generated from the real records, not a template. For example: "Drafted from 6 internal insights and 14 reviewed sources; 5 of 6 sections written by Jane Doe; approved by Jane Doe, Head of Content."
  - **Disclosure line.** An optional "AI-assisted, human-reviewed" statement the company can publish. The wording is editable, and it is never forced.
  - **Audit export.** The full trail (sources, approvals and threads) as a file, for compliance teams or clients.

### 16.7 Open questions for #6
- The exact bullet format for briefs, and how we test that briefs don't leak style. For example, compare the writer's output with and without the brief.
- The scope of the grammar check, which model it uses (the cheap tier, §14.5), and how suggestions are shown and accepted.
- Where the editorial record and exports are stored. This ties to the backend decision.
- The default wording of the disclosure line, plus localisation.
- Whether the tool should help a company decide when Article 50 applies to a piece, or leave that to the company's own judgement.
