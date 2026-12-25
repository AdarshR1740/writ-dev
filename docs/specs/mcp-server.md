# Spec: Writ in Claude (MCP server)
Status: built
Size: small

Written after the code (checklist 9.6). Test paths are relative to the repo root. The tool list is in `mcp-server/docs/TOOLS.md`.

## Goal
A writer can run the Writ workflow from Claude. Claude acts as the signed-in writer, so the same row-level rules apply as in the web app.

## Acceptance criteria
1. With no token, the hosted server tells Claude where to sign in. It publishes where the sign-in server is.
   Test: `mcp-server/src/http.test.ts`
2. A token not issued to an approved app, including the web app, is refused.
   Test: same file.
3. The hosted server serves the same tools as the local one and runs them as the signed-in writer. A session belongs to the person who started it.
   Test: same file.
4. A user over the limit gets 429 with Retry-After. Other users are not affected. The limit by address is checked before the token. One person can keep only a capped number of chats open.
   Tests: same file; `mcp-server/src/rate-limit.test.ts`
5. Over stdio, the server lists its tools and prompts, says clearly that stdio has no sign-in, and mentions only tools that exist.
   Test: `mcp-server/src/protocol.test.ts`
6. Every tool and prompt has an entry in the reference, with plain words on what it does and when. Read-only tools are marked as reading. `mcp-server/docs/TOOLS.md` matches the live server.
   Test: `mcp-server/src/tool-docs.test.ts`
7. The released tools and parameters keep working. Removing or narrowing one is caught, unless it is in the list of deliberate breaks (`mcp-server/COMPATIBILITY.md`; version 0.3.0 removed the gap analysis and the outline's SEO and GEO check).
   Test: `mcp-server/src/contract.test.ts`
8. Claude takes the edit lock for a write and refuses with the holder's name when someone else has it. It does not save over a step that changed after it read.
   Test: `mcp-server/src/levels.test.ts`
9. A health check reports a piece in a bad state (for example writing started without a confirmed outline).
   Test: same file (checkPiece).
10. A redirect link is accepted only for Claude's own addresses.
    Test: `web/src/lib/oauthConsent.test.ts`

11. Claude can check whether the outline still matches the idea, and save the result in the same shape as the app. The save is refused when the outline, scope or brief changed after Claude read it, and when the outline is confirmed.
    Test: `mcp-server/src/writ.test.ts` (the alignment check of the outline)

12. A piece can be finished: sections marked as written, the customer's approval, and sign-off of exactly the text that was shown.
    Tests and details: [mcp-finish-piece](mcp-finish-piece.md)

## Out of scope
- Deleting a piece through Claude. Not built.
