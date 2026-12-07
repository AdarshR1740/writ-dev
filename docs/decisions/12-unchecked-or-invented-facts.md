# §12. Pain point #2: unchecked or invented facts

### 12.1 How the market handles it today
- **Writesonic:** advertises a "citations verified" step, but doesn't say what it checks.
- **Jasper:** doesn't fact-check drafts. Citations appear only in Research Agent reports.
- **Frase:** shows no citations.
- **Perplexity:** used as a separate research layer; teams draft elsewhere.
- **Ahrefs' warning:** tools "fact-check" by comparing against whatever ranks on Google, which launders errors through consensus.
- **Careful teams:**
  - Extract every claim, then check it against the primary source.
  - Run the fact audit *before* line editing, and keep fact review separate from language editing.
  - Scale the review to the risk.
  - Keep a living list of trusted sources.
  - Editing costs an estimated 30–50% of writing time.

### 12.2 Failure modes, from easiest to hardest to catch
1. Invented statistics, quotes and named sources.
2. Real figures that are outdated or taken out of context.
3. A real source that doesn't support the claim attached to it. A Stanford-led study (Nature Communications, 2025) found 50–90% of responses weren't fully supported by their cited sources. Readers rarely open the links.

Tools that invent their search research and never audit claims sit at the worst end of all three.

### 12.3 Diagnosis and principle (user decision)
- "We are overthinking." AI can't yet reliably find the best sources, so **we don't try to make the AI verify itself.**
- **The user manually verifies every data point before drafting.**
- **Research is separated from drafting.**
- The part that matters most is **a good workflow for reviewing sources**.

### 12.4 Research at two levels
- Research happens at every step, but the scope changes:
  - the **outline** needs research on the piece as a whole;
  - **drafting a sub-section** needs research specific to that sub-topic.
- **Flow:**
  - Intake → Angle
  - → ① **Piece research** → ✋ review gate
  - → Outline, built only from approved items
  - → for each section: ② **Section research** (reuses approved piece items, plus targeted new search) → ✋ review gate → draft that section, using only that section's approved items.
- **Section timing (user decision): the writer chooses for each piece.**
  - **Just-in-time:** research → review → draft, one section at a time.
  - **Up front:** research all sections, review in one sitting, then draft them all.
- **Update from #6:** a **section brief** step now sits between each section's review gate and the draft, and drafting is manual by default (see §16.4).

### 12.5 The research item and the review gate
- **Each item has:**
  - the statement or data point (one sentence);
  - the **exact quoted passage**, shown beside it, with a link that jumps to the passage;
  - the source type: our card / primary / credible web page;
  - the publication date, with a staleness flag;
  - for secondary sources, a "trace to the original" note;
  - a status: unreviewed / approved / edited / rejected.
- **The review is mandatory:** you can't continue until every item in scope is approved or rejected.
  - Batches are kept small (about 8–15 per piece, 3–6 per section), so the gate doesn't get rubber-stamped.
  - One-key approve/reject, and the statement can be edited inline.
- **Allowed sources (user decision):** our cards, primary sources, and credible web pages.
  - **No allowlist.** Restricting domains "significantly limits research". Instead, the process inside the tool is strengthened and review is mandatory. Source type and age are made obvious instead.
- **Own cards (user decision):** trusted as true; the writer reviews only whether each card is relevant to the piece or section.

### 12.6 Search provider (user decision)
- **Default:** the search built into the company's own LLM key. No extra account or setup, and the cost lands on each company's own bill.
  - Claude's web search tool costs $10 per 1,000 searches plus tokens, and returns the cited passage, which a research item needs.
  - Gemini grounding is an alternative; its pricing is still to be confirmed.
- **Optional fallback:** the company's own search key (Tavily, Brave, SerpApi).
- **Why not a shared SerpApi account:** about 20–30 searches per piece means the free 250 searches a month cover roughly 10 pieces. A shared paid account makes us carry every customer's cost and rate limits, which is a pricing (#4) decision.

### 12.7 Manual sources (user decision)
- Users can add sources **by URL** (the #1 proxy, with a paste fallback) **or by paste**, at both the piece and section level.
- The source itself is trusted. The AI extracts items with quoted passages, and **those items go through the normal review gate**, because extraction can misread or misquote.

### 12.8 Source library (user decision)
- **The first proposal**, a company-wide library of approved data points, was judged overkill. Open problems: how the AI would look items up quickly, and how to handle many data points per page.
- **Adopted instead:** a manual **"Add to library" button on sources**, where the user picks highly interesting pieces.
- **Stored once per source:**
  - URL
  - title
  - publication date
  - saved text snapshot (survives page changes)
  - tags
  - date added
  - last checked
- **Use:** at research time, library sources with matching tags appear as suggestions. Items are **re-extracted from the snapshot for the current scope**, then reviewed. A page with 12 data points contributes only what each new piece needs.
- Tag matching only; no relevance search.

### 12.9 Open questions for #2
- Gemini grounding pricing, and the behaviour of each provider's search across Claude, Gemini and OpenAI.
- Exact batch-size limits per gate, and what happens when research returns too few approved items.
- How text-fragment deep links to the quoted passage behave across sites.
- Storage for library snapshots, which feeds the backend decision.
- Whether a post-draft check should flag numbers that don't come from approved items.
