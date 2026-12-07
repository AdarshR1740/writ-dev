# §8. Decision: onboarding through the systems teams already have

- **User principle:** assume every team already has some system for creating content. Classify what those systems are, then make it easy to share them with the tool. Don't invent a new capture process.
- **Every section ships with:**
  - a prompt the user pastes into their own AI tool, which returns the material in our format
  - a paste or upload box
  - a format check

  A separate "prompt kit" feature isn't needed, because each section already covers it.

### 8.1 Strategy and briefs
- Most teams have at least an **ICP and positioning**, so those are required.
- Other supporting documents are optional, and are likely to be very short.

### 8.2 Brand and voice rules, plus core voice
- Almost every team has these in some form, for example an organisation-wide skill or a Project used to treat text.
- The **core voice** is a general document with general guidelines on voice and philosophy, and it lives here.
- **Input:** paste, and **upload any files they have**.
- **AI combines** everything into one consolidated doc that the user can edit.
- When new material is added later, it is merged in, with a diff for approval. It is never silently regenerated.

### 8.3 Published archive and format style profiles
- **The problem the user raised:** writing style differs by format. A short post, a long-form blog, thought leadership and promotional social all read differently.
- **Solution:** core voice (§8.2) + **one style profile per format**, built from **perfect examples the user uploads**. Drafting receives only the profile for the format being written.
- **Templates to start from:**
  - Thought Leadership Blog
  - Thought Leadership LinkedIn Post
  - Long-form blog
  - Promotional social
  - Short-form social
  - Case study

  Users can also add a **custom format** they define themselves.
- **Input:** paste, upload, and URL.
- **URL handling:**
  - A server-side proxy fetches from domains that allow scraping.
  - If a fetch fails, the user is asked to paste the content and save.
  - **Paste only** for domains that obviously block scraping (e.g. LinkedIn, X).

### 8.4 Raw expert insight
- **Insight test:** a statement only this company could make. Could a competitor write this sentence?
- **Insight card schema:**
  - type: story, opinion, data point, technical detail, customer quote, or lesson
  - a one-sentence claim
  - 2–5 sentences of detail
  - source: who said it, where, and when
  - **citation level**
  - tags
- **Citation levels (user decision): public / internal only.**
  - Public cards can be quoted and attributed.
  - Internal cards shape the argument but are never named.
- **The workflow problem the user raised:**
  - Teams record demos and sales calls, but turn the transcripts into short summaries that lose the details we need.
  - **Required workflow change:** the team keeps a **separate column**. Our prompt analyses each transcript and produces that column.
  - 1,000 calls give 1,000 insight entries, which the user considers good information.
- **What this scale implies for the build:**
  - The per-call prompt must output fixed fields, so a CSV or spreadsheet column can be imported in bulk.
  - Each stage retrieves only the **top-N relevant cards**. Tags come first; relevance search may come later.
  - Near-duplicate cards are grouped, so **repetition becomes evidence** ("40 of our customer calls mention X"). This feeds pain points #2 and #5.
- **Extraction (user decision): both routes.**
  - The external prompt, run in the team's own AI tool.
  - In-app: paste a transcript and get cards back.

### 8.5 Proprietary data
- Most companies have little proprietary data; only a few do.
- **Copy-paste first**, with a supporting prompt.
- Uses the same card format (type = data point), plus these fields:
  - value
  - unit
  - period
  - sample size
  - source

### 8.6 Dropped
- **Saved research:** not needed.
- **Separate prompt kits:** covered by each section's prompt.
