# MCP and backend first, then the UI

Decided 25 Dec 2026 (user decision). It says in which order Writ is built from now on.

## Decision
1. Work goes to the MCP tools (Writ in Claude) and to the backend that they need.
2. The workflows are defined during this work, each one from its first step to its result.
3. All UI development is paused. The UI is finalized from the workflows, once all necessary functionality is built.

## What this means for the work
- Each piece of work starts from a workflow, not from a screen.
- No UI is built for it. What the workflow must show on screen later is written down with the workflow.
- The web app stays as it is. A backend change must not break it.
- The pause covers new pages and redesigns. The Pieces List page (Figna page "04 · Pieces List") is designed and not built. It waits.

## Where the UI stopped
The Scope, Research, Outline and Writing steps are redesigned and live, up to pull request 72. See [ui-redesign](ui-redesign.md).

## How MCP works in Writ (user decisions, 25 Dec 2026)
- A piece can go all the way from an AI app, from the idea to sign-off and export. Until now, sign-off was only in the web app.
- Claude, ChatGPT and Gemini can all use Writ through MCP.
- MCP and Writ's own AI are two separate things. The AI app does the thinking for MCP work. An MCP tool never starts Writ's in-app AI.
- The writer approves each step, with one question per step. A section's talking points and its draft are approved together. See [mcp-short-flow](../specs/mcp-short-flow.md).
- No new jobs for now: only what the web app does today.

## The map
[mcp-workflows](../specs/mcp-workflows.md) lists every workflow, what exists, what is missing, and what the UI must show later. The user has not approved the build order yet.
