# §15. Pain point #5: shallow research

### 15.1 What earlier decisions already cover
- **#1:** first-party substance, through insight cards and proprietary data cards (§8.4–8.5).
- **#2:** real search, research at the piece and section level, a mandatory review gate, manual sources and the source library (§12).
- **#3:** the scope defines what the piece must deliver (§13.4).

This section covers the remaining problem: **depth**. Research can feel shallow even when every source is real.

### 15.2 Why research feels shallow
1. **Everyone uses the same pool of sources.** AI research tools mostly read open, English, top-ranking pages, and can't get past paywalls. Every tool finds the same articles, so every piece says the same things.
2. **Breadth instead of depth.** "Deep research" mostly means following links from page to page, not analysing what is found. A JMIR review calls the analysis shallow and rarely new. Reviewers say Perplexity misses the strongest sources on broad topics.
3. **Quotes stitched together with no analysis.** Writing guides warn against "a multitude of quotes strung together by the occasional original sentence".
4. **Second-hand facts.** A blog quotes a news article that quotes a study. Experts go back to the original.
5. **Nothing first-hand.** No interviews, surveys or hands-on testing. This is the gap #1's insight cards fill.

### 15.3 Decision: the contract informs research but doesn't limit it (user decision)
- The scope's expectations shape the research questions. For example, "each technology has a named adopter" leads to a search for adopters.
- **Research isn't confined to the contract.** Open exploration of the topic, intent and competing coverage (§13.7) still happens. Findings outside the contract can suggest revising it.
- Research items are not mapped to expectations, and nothing is counted per expectation. The contract check (§13.6) is where gaps show up.

### 15.4 Decision: the depth mechanisms we build (user decisions)
1. **A mix of source types.**
   - Research deliberately searches for different kinds of source:
     - original research and reports
     - official docs and filings
     - practitioner sources (case studies, engineering blogs, conference talks)
     - critical or contrary views
     - raw data
   - Each research item's source type (§12.5) is extended to these categories.
   - The piece shows its mix, so "everything came from vendor blogs" is visible.
   - This is shown as information, not a target.
2. **An analysis step before the outline.** After piece research has been reviewed, the AI suggests where the real substance is:
   - **Tensions:** where sources disagree.
   - **Consensus vs. company insight:** where the company's cards confirm or contradict what everyone else says. "Everyone says X; our 40 customer calls say Y" is the strongest differentiator, and a piece no competitor can write.
   - **Open gaps:** what no source answers.

   The writer reviews this before outlining. It could use the chat-thread pattern (§13.5), decided per stage.
3. **Gaps become questions for the expert.**
   - Open gaps turn into specific questions for the subject-matter expert. For example: "No source covers how mid-market teams handle X. Do you have an internal view?"
   - The answers are saved as new insight cards (§8.4), which feeds back into #1.

### 15.5 Decision: follow-up passes stay manual (user decision)
- Tracing statistics to their original study, hunting for counter-evidence and finding named examples are passes that need an agentic browser to do well. The model APIs can't do them reliably today.
- **They are manual for now.** The tool supports the writer doing them:
  - The "trace to the original" note on secondary sources (§12.5) prompts the check.
  - Originals the writer finds are added as manual sources (§12.7) and go through the normal review gate.
- **Revisit when agentic browsing is available** through the API.

### 15.6 Open questions for #5
- How the AI classifies source type reliably, and how the writer corrects it.
- The output format of the analysis step: a list, a short memo, or a chat thread.
- How expert questions reach the expert (export, a share link, or pasting answers back) and how answers become cards.
- Whether contract revisions suggested by research need their own confirmation step.
