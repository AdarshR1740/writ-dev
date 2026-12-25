# Spec: One question per step in the AI app
Status: built (25 Dec 2026), not released yet
Size: small

## Goal
A writer takes a piece from idea to sign-off with one answer per step. A blog post with 6 sections needs about 11 answers. Before, it needed about 24.

## Decisions (user, 25 Dec 2026)
- The writer still approves each step: scope, research, outline and each section. Sign-off keeps its own question.
- The talking points and the draft of a section are shown together, and approved together.

## The flow
| Step | The writer sees | The one question |
|---|---|---|
| Brief and scope | The brief, the core question, the points | Create the piece with this scope? |
| Research | The findings with their sources | Which should I drop? The rest is approved |
| Outline | The outline, already checked against the idea | Go ahead with this outline? |
| Each section | Its points, the draft, what is still open | Happy with this section? |
| The whole piece | The text, and what the final checks found | What do you want to change, or is it ready? |
| Sign-off | The record | Sign off this piece? |

A post has no separate review of the whole piece, because its one text was approved a moment ago. It needs about 5 answers.

## Rules
1. The AI app does the work first, then shows the result and asks once. It never asks whether to start a step or run a check.
2. One yes covers everything in that message, and nothing that was not shown.
3. It fixes grammar and other clear mistakes itself. It shows only what is still open.
4. It asks before a draft only when the section cannot be written without something that only the writer knows.
5. It does not search again for each section. A section's research closes when its points are saved, so a source that the writer asks for later cannot be added. See "Known gap".
6. The writer sets the pace. They can ask to see the points first, or to skip a check.
7. It never changes a section that the writer approved, without a new yes.
8. Text that the writer typed in Writ is never replaced, or marked as written, on a yes to another text.
   Test for the rules: `mcp-server/src/protocol.test.ts` checks that the walkthrough has them. No test can check that a model follows them.

## Not in scope
Tools and database: nothing changes. `writ_get_workflow`, which gives this flow to apps that do not show prompts, comes later (see [mcp-workflows](mcp-workflows.md), workflow 0).

## Known gap
A new source for a section that is already being written. Both the section's and the piece's research are closed then, in the web app too. It needs a small change in the database (see [mcp-workflows](mcp-workflows.md), workflow 5).

## Risk
A wrong direction is seen only with the draft. Then the section is written again.
