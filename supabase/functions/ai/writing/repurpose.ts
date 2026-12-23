// Repurposing: a plan in front of the target format's normal workflow.
// Moved out of ai/writing.ts without changes to what the tasks do.

import { UserError } from "../../_shared/cors.ts";
import { admin, requireRole } from "../../_shared/supabase.ts";
import { recordUsage, runModel } from "../../_shared/llm.ts";
import { approvedItems, sectionTexts, loadPiece } from "../../_shared/context.ts";
import { type Prepared } from "../prepared.ts";
import { promptSet } from "../../_shared/prompt-overrides.ts";
import { assemble } from "../../_shared/assemble.ts";
import { isOneSection } from "../../_shared/outline.ts";
import { type AiBody } from "../../_shared/schemas.ts";
import { str, obj, list } from "./common.ts";

// Repurposing: a plan in front of the target format's normal workflow
// ---------------------------------------------------------------------------

export const REPURPOSE_BASE = `ROLE
You plan how to repurpose a company's finished content into another format. You plan; the writer decides and writes.

WHAT YOU RECEIVE
- One or more <source> pieces: their sections, and their approved research as numbered items [1], [2].
- <target_format>: the format to produce, its outline and contract mode, and its style profile.
- <specific_requirements>: extra instructions from the writer.

RULES
- Use only what the source pieces and their approved research contain. Never invent facts.
- Refer to research items by their number.
- Follow the writer's specific requirements when given.

OUTPUT FIELDS
- entries: the new pieces. Each has heading, angle, notes (for the writer), items (research item numbers) and sections (heading + purpose).
- not_translated: what doesn't carry over to the new medium. Empty unless the shape below asks for it.
- gaps: material the sources don't cover. Empty unless the shape below asks for it.`;

export const REPURPOSE_SHAPES: Record<string, string> = {
  split: `SHAPE: SPLIT one source into several pieces in the target format.
1. Find the distinct key points worth a piece of their own. Usually 3 to 7; fewer is fine if the source doesn't support more.
2. Each entry is one new piece: "heading" states the point; "angle" is the story or framing that makes this piece different from the others; "notes" are for the writer; "items" are the research items that support it.
3. Points must not overlap. Similar is fine; repeated is not.
4. Leave "sections" empty unless the target format has an outline.`,
  adapt: `SHAPE: ADAPT one source into exactly ONE piece in a different medium.
1. Return exactly one entry.
2. Map the source onto the target format's structure. List the target sections in order, each with a purpose saying which source sections or points it draws on. Use the target format's fixed outline when it has one.
3. In "not_translated", list what doesn't carry over to the new medium (tables, long citations, visual references) and say how to handle each.`,
  combine: `SHAPE: COMBINE several sources into exactly ONE longer piece.
1. Return exactly one entry.
2. Group the sources' points into themes. Propose the sections in a sensible order, each with a purpose naming which sources it draws on.
3. In "gaps", list the connecting material none of the sources covers. It will need new research or the writer's own knowledge.`,
};

const repurposeSchema = obj({
  entries: list(obj({
    heading: str,
    angle: str,
    notes: str,
    items: list({ type: "integer" }),
    sections: list(obj({ heading: str, purpose: str })),
  })),
  not_translated: list(str),
  gaps: list(str),
});

/** The source pieces as prompt text, and the research items they number (so the model's [n] can be mapped back to ids). */
async function sourceBlocks(plan: { company_id: string; source_piece_ids: unknown }): Promise<{ parts: string[]; items: { n: number; id: string }[] }> {
  // Sources: their text (by section) and approved research, numbered across all sources.
  const items: { n: number; id: string }[] = [];
  const parts: string[] = [];
  for (const sourceId of plan.source_piece_ids as string[]) {
    const src = await loadPiece(sourceId);
    if (src.company_id !== plan.company_id) throw new UserError("A source piece belongs to another company.");
    const { data: secs } = await sectionTexts(src.id, "heading, content");
    const approved = await approvedItems(src.id);
    const { data: sectionItems } = await admin.from("research_items").select("id, statement, source_type").eq("piece_id", src.id)
      .eq("scope", "section").eq("status", "approved");
    const all = [...approved.map((a) => ({ id: a.id, statement: a.statement, source_type: a.source_type })), ...(sectionItems ?? [])];
    const lines = all.map((a) => {
      const n = items.length + 1;
      items.push({ n, id: a.id as string });
      return `[${n}] (${a.source_type}) ${a.statement}`;
    });
    const code = (src as unknown as { code?: string; version?: number }).code ?? "";
    const version = (src as unknown as { version?: number }).version ?? 1;
    parts.push(`<source id="${code} v${version}" title="${src.title.replace(/"/g, "'")}">
${assemble(secs ?? [])}

<approved_research>
${lines.join("\n") || "(none)"}
</approved_research>
</source>`);
  }
  return { parts, items };
}

/** The target format as prompt text: its name, outline and contract mode, and its style profile. */
function targetBlock(format: { name?: string; description?: string; recipe?: unknown } | null, profile: { content?: string } | null): string {
  const recipe = (format?.recipe ?? {}) as { outline?: { mode?: string; template?: string[] }; contract?: { mode?: string } };
  return `<target_format name="${format?.name}">
${format?.description ?? ""}
Outline: ${isOneSection(recipe.outline?.mode) ? "none (single section)" : recipe.outline?.mode === "fixed" ? `fixed: ${(recipe.outline.template ?? []).join(" / ")}` : "free"}
Reader contract: ${recipe.contract?.mode ?? "full"}
${profile?.content?.trim() ? `Style profile:\n${profile.content.trim()}` : ""}
</target_format>`;
}

export async function prepareRepurpose(userId: string, body: AiBody): Promise<Prepared> {
  const { data: plan } = await admin.from("repurpose_plans").select("*").eq("id", (body.plan_id ?? "")).maybeSingle();
  if (!plan) throw new UserError("Plan not found.", 404);
  await requireRole(userId, plan.company_id, "member");
  if (plan.status !== "draft") throw new UserError("This plan was already used.");
  const { data: format } = await admin.from("formats").select("name, description, recipe").eq("id", plan.target_format_id).single();
  const { data: profile } = await admin.from("context_documents").select("content").eq("format_id", plan.target_format_id).maybeSingle();

  const { parts, items } = await sourceBlocks(plan);
  const target = targetBlock(format, profile);
  const oneSection = isOneSection((format?.recipe as { outline?: { mode?: string } } | null)?.outline?.mode);
  const user = `${parts.join("\n\n")}\n\n${target}\n\n<specific_requirements>\n${plan.instructions || "(none)"}\n</specific_requirements>`;
  const prompts = await promptSet(plan.company_id);
  const system = `${prompts("repurpose.base", REPURPOSE_BASE)}\n\n${prompts(`repurpose.${plan.shape}`, REPURPOSE_SHAPES[plan.shape])}`;
  return {
    companyId: plan.company_id,
    taskType: "reason",
    system,
    user,
    expectedOutputTokens: 2500,
    run: async () => {
      const r = await runModel<{ entries: { heading: string; angle: string; notes: string; items: number[]; sections: { heading: string; purpose: string }[] }[]; not_translated: string[]; gaps: string[] }>(
        plan.company_id, { taskType: "reason", system, user, schema: repurposeSchema, schemaName: "repurpose_plan", maxTokens: 16000 },
      );
      await recordUsage(plan.company_id, userId, "repurpose_plan", "reason", r);
      const entries = (plan.shape === "split" ? r.data.entries : r.data.entries.slice(0, 1)).map((e) => ({
        heading: e.heading,
        angle: e.angle,
        notes: e.notes,
        item_ids: e.items.map((n) => items.find((i) => i.n === n)?.id).filter((x): x is string => Boolean(x)),
        // A piece that is one section has none to plan, whatever the model returned.
        sections: oneSection ? [] : e.sections,
      }));
      const proposal = { entries, not_translated: r.data.not_translated, gaps: r.data.gaps };
      const { error } = await admin.from("repurpose_plans").update({ proposal }).eq("id", plan.id);
      if (error) throw error;
      return { proposal, cost_usd: r.costUsd, model: r.model };
    },
  };
}

// ---------------------------------------------------------------------------
