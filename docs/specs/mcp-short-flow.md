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
The tools stay the same. `writ_get_workflow`, which gives this flow to apps that do not show prompts, comes later (see [mcp-workflows](mcp-workflows.md), workflow 0).

## Trial (25 Dec 2026)
A real AI model (Claude Sonnet) took a post and a blog post of 4 sections from idea to sign-off, on a temporary local database with a made-up company. It had only the tools and the prompt. Claude played the writer.

- **Answers needed:** 5 for the post. For the blog 9 is the least; the trial took 12, because the writer asked for changes on purpose.
- **Refused calls:** none in the normal flow.
- **Held in the difficult cases:** it kept the writer's own text until they said yes, it said that a late source cannot be added, it showed new wording before it went on, and it did not sign off on a yes that came before the checks.
- **Found and fixed:** formats added from the chat had the blog workflow, so a post was planned in sections with headings. A post got too many points and sources. `writ_get_section` showed no research for a post. The sign-off record counted a source twice.
- **Every format:** a script took one piece of each of the 14 standard formats to sign-off through the tools, with fixed text. It found that five formats have web search off and the guidance did not say what to do then. It does now.
- **Not covered:** other AI apps, a real model with a fixed outline, AI drafts off, sub-headings, and how a real writer finds it.

## Correction of older formats (user decision, 25 Dec 2026)
Formats that were added from the chat before this release keep the blog workflow until the migration `20261227000000_format_presets_from_chat.sql` runs. It gives 12 kinds of format the settings of the web app. It changes only a format that has exactly the settings it was added with. The two blog formats and all pieces stay as they are.

Tested by hand on a temporary database, with every earlier version of the settings: 36 of 36 untouched formats were corrected, 42 of 42 edited copies stayed the same, and a second run changed nothing. There is no automated test, because it runs once.

One case cannot be told apart: somebody who chose the base "Long-form" for a post or a newsletter on purpose and changed nothing else. That format is corrected too.

To undo it for one format, change its settings on the Workflow tab.

## Known gap
A new source for a section that is already being written. Both the section's and the piece's research are closed then, in the web app too. It needs a small change in the database (see [mcp-workflows](mcp-workflows.md), workflow 5).

## Risk
A wrong direction is seen only with the draft. Then the section is written again.
