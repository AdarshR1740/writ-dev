// Learning from the writer: edits and feedback become voice memory suggestions.
// Moved out of ai/writing.ts without changes to what the tasks do.

import { UserError } from "../../_shared/cors.ts";
import { admin } from "../../_shared/supabase.ts";
import { sectionTexts, contextFor, on, requireStep, logEvent } from "../../_shared/context.ts";
import { type Prepared } from "../prepared.ts";
import { promptSet } from "../../_shared/prompt-overrides.ts";
import { assemble } from "../../_shared/assemble.ts";
import { type AiBody } from "../../_shared/schemas.ts";
import { str, obj, list, pieceFor, task } from "./common.ts";

// Learning from the writer: edits and feedback -> voice memory suggestions
// ---------------------------------------------------------------------------

export const LEARN_SYSTEM = `ROLE
You learn how a company's writer wants their writing to read, from what they changed and what they said.

WHAT YOU RECEIVE
- <core_voice> and <voice_memory>: the rules that already exist.
- <ai_draft> next to <writer_kept>: an AI draft and what the writer kept.
- <assembled_draft> next to <published_version>: what was assembled and what was finally published.
- <writer_messages>: what the writer said during the piece.

STEPS
1. Compare each AI draft with what the writer kept, and the assembled draft with the published version. Note what the writer changed, cut or added, and notice patterns.
2. Read the writer's messages for stated preferences.
3. Turn each clear pattern into one voice rule.
4. Drop any rule that is already in the core voice or the voice memory, that only applies to this topic, or that you cannot point to evidence for.

GOOD RULES are specific, behavioural and reusable across pieces:
- "Open with the claim, not the context."
- "Never use 'leverage'."
- "Write numbers as digits."
BAD RULES are vague ("Be more engaging") or topic-specific ("Mention Acme in the intro").

OUTPUT
- rules: at most 6, or an empty list. Each has "rule" (one sentence) and "evidence" (a short quote or
  description of what you saw).`;

const learnSchema = obj({ rules: list(obj({ rule: str, evidence: str })) });

export async function prepareLearn(userId: string, body: AiBody): Promise<Prepared> {
  const piece = await pieceFor(userId, body);
  requireStep(piece, on(piece, "signoff.learn"), "Learning from pieces");
  const { data: sections } = await sectionTexts(piece.id, "heading, content, ai_draft");
  const { data: full } = await admin.from("pieces").select("final_text").eq("id", piece.id).single();
  const { data: threads } = await admin.from("threads").select("thread_messages(role, content)").eq("piece_id", piece.id);
  const writerSaid = (threads ?? []).flatMap((t) => (t.thread_messages ?? []) as { role: string; content: string }[])
    .filter((m) => m.role === "writer").map((m) => `- ${m.content}`);
  const edits = (sections ?? []).filter((s) => s.ai_draft && s.ai_draft.trim() !== s.content.trim())
    .map((s) => `<section heading="${s.heading}">\n<ai_draft>\n${s.ai_draft}\n</ai_draft>\n<writer_kept>\n${s.content}\n</writer_kept>\n</section>`);
  const assembled = assemble(sections ?? []);
  const published = full?.final_text?.trim() && full.final_text.trim() !== assembled.trim()
    ? `<assembled_draft>\n${assembled}\n</assembled_draft>\n<published_version>\n${full.final_text}\n</published_version>`
    : "";
  if (!edits.length && !published && !writerSaid.length) {
    throw new UserError("Nothing to learn from yet: no edited AI drafts, no pasted final version, no feedback messages.");
  }
  const context = await contextFor(piece, ["core_voice", "voice_memory"]);
  const user = `${context}\n\n${edits.join("\n\n")}\n\n${published}\n\n<writer_messages>\n${writerSaid.join("\n") || "(none)"}\n</writer_messages>`;
  return task<{ rules: { rule: string; evidence: string }[] }>("learn_voice", "reason", piece, userId, (await promptSet(piece.company_id))("learn", LEARN_SYSTEM), user,
    learnSchema, 800, async (data, cost, model) => {
      await logEvent(piece, userId, "voice_learned", { suggestions: data.rules.length });
      return { rules: data.rules, cost_usd: cost, model };
    });
}

// ---------------------------------------------------------------------------
