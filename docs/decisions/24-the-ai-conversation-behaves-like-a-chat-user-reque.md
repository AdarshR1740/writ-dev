# §24. The AI conversation behaves like a chat (user request)

- **Shape.** The scope and outline conversations open from an "Ask AI" button into a full-width window. The newest
  message is always in view, the box to type in is pinned at the bottom, Enter sends and Shift+Enter starts a new
  line. Each AI reply can be copied, and the latest can be retried (the reply is replaced by a fresh answer to the
  same message). The form behind it collapses to a bar and is saved automatically before each send, so the AI
  always sees the writer's latest edits.
- **Web access on request.** When the writer's message asks to look something up (search, competitors, latest,
  statistics and similar words), the AI first runs a web lookup (up to three searches, Anthropic or OpenAI key) and
  answers from what it found, naming the sites. The findings and the pages are stored with the reply, shown under
  it as "Looked up on the web", and passed to every later turn. With another provider the AI says it can't look
  things up. Lookups are recorded in usage as research.
- **Carry-over.** Every turn receives the earlier turns *including what each one suggested* (the scope or outline it
  proposed) and any web findings, not just the reply text, so a later "make point 3 shorter" refers to the actual
  suggestion.
- **Known limit.** Whether to search is decided by keywords in the writer's message, not by the model, so an
  unusual phrasing may not trigger it; asking to "search the web" always does.

### 24.1 The conversation became a general chat (replaces the keyword-triggered lookup above)

- **Why:** a keyword list can't know when a writer wants the web, and the AI had to return a scope on every turn,
  which made it read like a form, not a chat. Writers also ask things beyond the piece.
- **How it works now:** the AI is a general assistant that knows the piece. It replies in free text, streamed as it
  is written. Web search is a tool the model uses whenever it decides it needs one (up to four searches a turn),
  for any subject, with no topic guardrails. Proposing a scope or an outline is a second tool it calls only when it
  has one; the proposal appears as a card with "Use this suggestion". The conversation is sent as real chat turns
  and each earlier proposal travels with its turn.
- **Uses** the same controls as before: Copy, Retry, Stop, the pinned box, auto-save of the form before each send.
- **Needs an Anthropic key.** With another provider the conversation says so; the older single-shot suggestions
  (`contract_suggest`, `outline_suggest`) remain on the server but the screens no longer call them.
- **Cost:** search is billed per search and the longer history costs tokens. Both are recorded as usage
  (`chat_scope`, `chat_outline`) and count against the budget.

### 24.2 Back to the simple conversation (supersedes 24.1)

- The streaming, model-driven chat only worked with Anthropic and produced an empty reply once, so the screens use
  the earlier single-request conversation again: any provider can suggest a scope or an outline; "Search the web"
  (a tick, or a search asked for in words) runs a lookup first on an Anthropic or OpenAI key; Copy, Retry, the
  pinned box and formatted replies stay. Reliability was chosen over live streaming. The 24.1 design is in git
  history (commit b849579) if it is wanted again.

### 24.3 Every confirmed step can be taken back to review (user request)

- Scope ("Reopen scope"), research ("Reopen research", for the piece and for a section whose brief is not yet
  confirmed), the outline ("Reopen outline") and each written section ("Reopen") can be reopened. A step reopens
  while the step after it is still open; to go further back, reopen the later steps first, and the error says which.
  Nothing is deleted. Writing that has started blocks reopening the scope or research, and a signed-off piece is
  revised instead. Each reopening is recorded in the editorial record.
