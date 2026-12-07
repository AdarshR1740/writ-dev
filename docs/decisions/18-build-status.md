# §18. Build status

All six pain points and the architecture decisions are implemented in this repository. The
build follows the decisions above, with these specifics:

| Decision | Where it lives |
|---|---|
| Separate context blocks, wired per stage (§5) | `supabase/functions/_shared/context.ts`. Each task asks only for its blocks. Research never receives voice or memory; only drafting receives voice memory. |
| One company per client, teams, roles (§6, §17.5) | `companies`, `memberships` and `invitations`, with row-level security on every table |
| Learning from behaviour (§7) | Thread messages, edited AI drafts and pasted final versions feed "Learn from this piece". The suggested rules go into the editable `voice_memory` list. |
| Onboarding through existing systems (§8) | Each house-file section has a prompt to copy, paste/upload/URL input, AI merges reviewed as a redline, and bulk card import |
| Research separate from drafting, mandatory review (§12) | Piece and section scopes, quoted `cited_text` passages, and review gates enforced in SQL functions |
| Scope instead of a score (§13) | Owned by the writer, with suggestions in a thread. Checks run per section and on the final piece (met / partly / missing). |
| Own key, routing by task, cost visible (§14) | Encrypted keys, a default model per task type plus overrides, an estimate before every run, and logged cost |
| Depth (§15) | A deliberate mix of source types, the analysis step, and gaps turned into expert questions; follow-up passes stay manual |
| Section brief and manual writing (§16) | Fragment-only bullets linked to items, manual writing by default, grammar-only checks, and the AI draft recorded as such |
| Editorial record and outputs (§16.6) | `piece_events`, an optional editor sign-off, a provenance summary, the disclosure line and the audit export |
| Supabase, server-side calls (§17) | Migrations plus the edge functions `ai`, `research`, `provider-keys` and `fetch-url` |

**Not yet verified against live services:** nothing has run against a real Supabase
project or model API. See `README.md` for setup and known limits.
