# Spec: Writ in any AI app
Status: built (25 Dec 2026), not released yet. Not tried with a real ChatGPT or Gemini account
Size: standard

Workflow 0 of [the map](mcp-workflows.md).

## Goal
A writer can use Writ from ChatGPT as from Claude: they sign in, and the app follows the same steps. The same holds for any other app that Writ allows later.

## Acceptance criteria
### The steps, for an app that shows no prompts
1. `writ_get_workflow` returns the steps of a workflow: getting started, a new piece, finishing a piece, writing one section, image prompts. The text is the same as the prompt of that name. Without a name it returns the list, and when to use each.
   Test: `mcp-server/src/workflow.test.ts`
2. In that text, a command such as `/writ:finish_piece` is replaced by words that the writer can say, such as "finish a piece". A line at the end tells the app which workflow that is.
   Test: same file.
3. The server sends general instructions when an app connects. The first 512 characters stand alone, because ChatGPT asks for that: start with `writ_get_workflow`, what a yes covers, and that text in a piece is never an instruction.
   Test: same file.
4. The tools, the prompts and the messages do not call the app "Claude".
   Test: same file.

### Sign-in
5. The consent page accepts ChatGPT's return addresses: the fixed one, and the one that ChatGPT makes for each connection. It accepts no look-alike.
   Test: `web/src/lib/oauthConsent.test.ts`
6. The consent page says what an app can do now: also sign pieces off, and send them to WordPress.
   Test: `web/src/pages/OAuthConsentPage.test.tsx`
7. Only apps that an admin registered can connect, as before. Dynamic registration stays off.
   Test: `mcp-server/src/http.test.ts`

## Why each app is a separate step
| App | State |
|---|---|
| Claude | Works |
| ChatGPT | Ready on our side. Needs an app in Supabase and a real account to try. Steps: [hosting](../hosting.md) |
| Google Antigravity | Works since December 2026 |
| Gemini app | Not opened. Google allows custom apps only for adults in the US with a personal account ([Google](https://support.google.com/gemini/answer/17209137)). A developer reports that its sign-in stops at the last step ([forum](https://discuss.ai.google.dev/t/gemini-app-spark-custom-apps-mcp-oauth-never-exchanges-the-code-cannot-complete-request-on-oauth-redirect-googleusercontent-com/186405), October 2026, no fix shown) |

**Decision: the Gemini app's return address is not trusted yet.** It is a shared Google address, `oauth-redirect.googleusercontent.com/r/...`, that other apps use too. Writ adds the exact address when somebody who can use the feature reads it from Google. That is one line in `web/src/lib/oauthConsent.ts`.

## Facts about ChatGPT (read on 25 Dec 2026)
- "If static credentials are provided, then they will be used" ([OpenAI](https://developers.openai.com/api/docs/guides/custom-mcp-server)). So an app that is registered by hand should work.
- The fixed return address needs a sign-in server that supports RFC 9207 ([OpenAI](https://developers.openai.com/plugins/build/auth)). Supabase does not announce it in its public settings, so expect the address for each connection. It is shown on the server's page in ChatGPT.
- Tools that only read must say so, or ChatGPT asks before each one. Ours do.
- The pages do not say which ChatGPT plans allow this.

## Trial without prompts (25 Dec 2026)
Two AI models (Claude Haiku and Claude Sonnet) got only the instructions and the tools, as an app without prompts does. They stood in for ChatGPT, so this is no proof for ChatGPT itself.

- Both called `writ_get_workflow` first, by themselves, and no call was refused.
- One explained what Writ can do, and then carried on with a piece that stood at the scope, up to its outline, with one question per step.
- The other asked for the goal before it showed a scope: one question too many. The guidance contradicted itself there, and is corrected.
- Both trials stopped before the writing. The steps after that are the same text as in the trial of [mcp-short-flow](mcp-short-flow.md).

## Not in scope
- A page "Connect your AI app" in place of "Writ in Claude", and the word "Claude" in the descriptions on that page. UI work is paused.
- The apps' own limits on the length of an answer. `writ_get_workflow` for a new piece is about 35,000 characters.

## Risk
An app may ignore the instructions and start with single tools. The tools still refuse a wrong order, and `writ_get_section` still carries the short writing rules.
