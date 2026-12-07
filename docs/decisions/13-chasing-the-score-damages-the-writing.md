# §13. Pain point #3: chasing the score damages the writing

### 13.1 How the scores work today
- **SEO content scores (Surfer 0–100, Clearscope letter grades).**
  - Surfer crawls the pages that currently rank and extracts the terms related to the keyword. It then blends four things: how well you cover those terms (the heaviest weight), your length compared with the top results, your heading and paragraph structure, and your images.
  - The score measures how closely a piece resembles what already ranks, not how good it is.
  - The tools disagree with each other. One article scored 92 in Surfer and B+ in Clearscope, and another scored 67 and A.
  - We found no independent study showing that either score predicts rankings.
- **Readability scores (Hemingway grade level, Grammarly).** These push every sentence toward plainness, whatever the format.
- **AI-detector scores.**
  - They are unreliable. Turnitin admits a 1% false-positive rate, and Vanderbilt dropped its detector.
  - They flag clear, well-structured writing as "predictable".
  - Writers chasing "0% AI" report that clarity suffers and forced edits break the meaning.

### 13.2 What goes wrong when writers chase a score
- **Keyword stuffing.** One Surfer user admits to "sentences that made no sense just to reach a 100".
- **Sameness by design.** A score built from the top 10 results rewards repeating them. That works directly against pain point #1.
- **Diminishing returns.** Reviewers say pushing B2B content past roughly 80–85 makes it worse.
- **Fake scores exist.** One tool we looked at starts every piece at 96, subtracts points for banned words and long sentences, and clamps the result to 70–99.
- **The wider shift.** AI search engines increasingly cite pages outside Google's top 10; one reported figure is 38% of AI Overview citations. The strongest reported signal is data or insight the engine can't find elsewhere. These are vendor studies, but the direction supports #1 and #2.

### 13.3 The first proposal, and why it was rejected (user feedback)
- **The proposal:** replace the score with a checklist of facts, originality, voice drift, coverage and format fit.
- **Why the user rejected it:** it was still scoring, just broken into its underlying parts.
  - Counting facts and original facts is a target.
  - "Drift from core voice" is subjective, and there is no sound way to calculate it.
  - "Coverage" is keyword research by another name.
  - "Format fit" fixes the word count in advance, instead of letting the length come from what research actually finds.
- **The user's principle:** avoid scoring in the conventional sense. Instead, test whether the content actually answers the question the reader expects it to answer, and make that test specific.

### 13.4 Decision: the scope
- **What it is:** a short list of specific, testable expectations for one piece, agreed before the outline.
- **Worked example (the user's): "Emerging supply chain technologies".**
  - **Core question:** what are the emerging supply chain technologies?
  - **Expectations:**
    1. The technologies are listed up front.
    2. Each technology gets a real deep dive: what it is, its role in the supply chain, who uses it, and its limits.
    3. The maturity claims match reality, and are backed by approved research items (§12).
    4. The reader can act on it: which technologies matter, given the ICP.
- **The quality bar:** every expectation must be concrete enough to fail. "Covers the topic well" is not allowed. "Every technology has a named adopter" is.
- **Intent decides the shape of the piece.** "What are X" calls for a list plus deep dives. "How to" calls for steps. "Should I" calls for a decision framework.
- **Length is not planned in advance.** It comes out of the expectations and the research.

### 13.5 Decision: how the contract is written (user decision)
- **The writer writes and the AI suggests.**
  - The AI's first suggestion is drafted from the intent, what ranking pages cover and skip, and the ICP.
  - The writer spots what's missing and asks the AI to revise. They iterate a few times, then the writer **confirms**.
- **It works like a chat conversation.** Each round is a message in a thread attached to the contract. That makes it easier for users to follow, and they can trace back why an expectation was added or dropped.
- **Possible broader use:** the same pattern (AI proposes, writer critiques in a thread, writer confirms) could apply to other gates (research items, outline, sections). That will be **decided stage by stage later**.
  - The writer's messages would also feed the feedback log (§7).

### 13.6 Decision: checking against the contract (user decision)
- **The check runs three times:**
  1. **After the outline:** catches structural gaps, such as a missing deep dive, before any drafting.
  2. **After each section:** checks only the expectations that section is responsible for.
  3. **After the full draft:** a final pass over every expectation.
- **The result for each expectation** is **met / partly met / missing**. It comes with a quote from the draft as evidence, or a pointer to the gap. There is no number and no overall grade.
- **How a gap gets fixed:** the writer adds or extends a section, or runs more research (§12.4).

### 13.7 Decision: SEO as research input, plus external detectors (user decisions)
- **Keywords, competitors and coverage are kept.** They are "excellent indicators of what is currently working". They are part of research (§12, piece level), not a separate optimisation step.
- **Search and user intent** ultimately decide what a piece should be.
- **The primary keyword is an input.** By the time writers reach our tool, they have usually already done keyword research in a tool like Semrush.
  - They enter the primary keyword in the brief at intake.
  - The tool does not select keywords, and search volume data is out of scope.
- **SerpApi's role:** search-specific research for particular tasks (for example ranking pages, "People also ask" and related searches). These tasks will be defined as we go.
- **AI detectors: link out, don't build.**
  - A small panel links to well-known detectors, for example GPTZero, Originality.ai and Copyleaks, with a one-line note on their unreliability.
  - No integration, and no detector score inside the app.

### 13.8 Open questions for #3
- Whether the chat-thread pattern applies to the research, outline and section gates.
- How to keep AI-suggested expectations concrete: templates by intent type, and examples.
- Which SerpApi tasks are worth the cost, and whether they need the optional search key from §12.6.
- What happens when an expectation can't be met because research found too little. Drop it, flag it, or narrow the piece?
- Which external detectors to list, and how often to review the list.
