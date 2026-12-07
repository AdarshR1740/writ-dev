// A small made-up company for the handler tests (not a test itself): one piece, one section, one saved AI key, and fakes for the
// AI providers. `world()` gives the answer function for `useFakeDb`, and records every write so a test can read what was saved.

import { arg, asked, COMPANY, jsonResponse, PIECE, type Query, type Reply, SECTION, USER } from "./test-harness.ts";
import { encrypt } from "./crypto.ts";

export interface Write {
  table: string;
  op: "insert" | "upsert" | "update" | "delete";
  row: unknown;
  query: Query;
}

/** Answers one table's questions: a Reply, or nothing to fall back on the defaults. */
export type TableFn = (q: Query) => Reply | void;

export interface WorldOptions {
  role?: "member" | "editor" | "owner";
  piece?: Record<string, unknown>;
  section?: Record<string, unknown> | null;
  contractConfirmed?: boolean;
  provider?: "anthropic" | "openai" | "gemini" | "local" | null;
  budget?: { monthly_budget_usd: number | null; budget_hard_limit: boolean };
  spent?: number;
  /** Rows for a table by name; a function gets the query. Wins over the defaults. */
  tables?: Record<string, TableFn | object | null>;
  lockHeldBy?: string | null;
  /** Answers for other database functions by name. */
  rpc?: Record<string, Reply>;
}

export const RECIPE = {
  research: { enabled: true, web_search: true, manual: true, library: true, serp: true, max_searches: 6 },
  sections: { research: true },
};

export const writeOf = (q: Query): Write["op"] | null => {
  for (const op of ["insert", "upsert", "update", "delete"] as const) if (asked(q, op)) return op;
  return null;
};

export async function world(opts: WorldOptions = {}) {
  const key = opts.provider === null ? null : await encrypt("sk-test-key-0123456789abcdef");
  const provider = opts.provider ?? "anthropic";
  const piece = {
    id: PIECE, company_id: COMPANY, title: "Weekly planning", code: "SI-9", topic: "weekly demand planning", primary_keyword: "demand planning",
    goal: "", audience_notes: "", stage: "research", format_id: null, recipe: RECIPE, brief_extra: {}, ...(opts.piece ?? {}),
  };
  const section = opts.section === null ? null : {
    id: SECTION, piece_id: PIECE, company_id: COMPANY, position: 1, level: 2, depth: "standard", heading: "Why weekly", purpose: "the case for weekly", expectation_ids: [],
    status: "research", brief: null, content: "", ai_draft: null, content_rev: 0, structure: null, points: null, ...(opts.section ?? {}),
  };
  const writes: Write[] = [];

  const answer = (q: Query): Reply | void => {
    const op = writeOf(q);
    if (op) writes.push({ table: q.table, op, row: arg(q, op)?.[0], query: q });
    const override = opts.tables?.[q.table];
    if (typeof override === "function") {
      const r = override(q);
      if (r) return r;
    } else if (override !== undefined && !op) return { data: override };

    if (op) {
      if (op === "insert" && asked(q, "select")) {
        const rowArg = arg(q, op)?.[0];
        const rows = Array.isArray(rowArg) ? rowArg : [rowArg];
        return { data: q.single ? { id: `${q.table}-new` } : rows.map((_r, i) => ({ id: `${q.table}-${i + 1}` })) };
      }
      return { data: null };
    }
    switch (q.table) {
      case "memberships": return { data: { role: opts.role ?? "editor" } };
      case "pieces":
        if (asked(q, "select", "section_timing")) return { data: { section_timing: "free" } };
        return { data: piece };
      case "piece_sections": return q.single ? { data: section } : { data: [] };
      case "piece_contracts": return { data: { confirmed_at: opts.contractConfirmed === false ? null : "2026-03-01T00:00:00Z", core_question: "Why weekly?", expectations: ["E1", "E2"] } };
      case "provider_keys": return { data: key && { id: "k1", provider, base_url: null, provider_key_secrets: [key] } };
      case "companies": return { data: { monthly_budget_usd: null, budget_alert_pct: 80, budget_hard_limit: false, ...(opts.budget ?? {}) } };
      case "model_overrides": return { data: null };
      case "prompt_overrides": return { data: [] };
      default: return { data: q.single ? null : [] };
    }
  };

  const rpc = (fn: string, args: Record<string, unknown>): Reply | void => {
    if (opts.rpc?.[fn]) return opts.rpc[fn];
    void args;
    if (fn === "month_spend") return { data: opts.spent ?? 0 };
    if (fn === "call_lock_acquire") {
      return opts.lockHeldBy ? { data: { ok: false, holder_label: opts.lockHeldBy, since: "2026-03-05T10:00:00Z" } } : { data: { ok: true, token: "tok" } };
    }
    if (fn === "call_lock_check") return { data: { ok: true } };
  };

  /** What was written to this table, in order. */
  const wrote = (table: string, op?: Write["op"]) => writes.filter((w) => w.table === table && (!op || w.op === op));
  return { answer, rpc, writes, wrote, piece, section };
}

export { USER };

// --- the AI providers ---

export interface AnthropicBlock {
  text: string;
  citations?: { cited_text: string; url?: string; title?: string; document_title?: string }[];
}

/** A streamed Anthropic answer with these text blocks, as the API's server-sent events. */
export function anthropicReply(blocks: AnthropicBlock[], usage: { input?: number; output?: number; searches?: number } = {}, stop = "end_turn"): Response {
  const events: [string, unknown][] = [
    ["message_start", { type: "message_start", message: { id: "msg_1", type: "message", role: "assistant", model: "claude-sonnet-5-5", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: usage.input ?? 1000, output_tokens: 0 } } }],
  ];
  blocks.forEach((b, index) => {
    events.push(["content_block_start", { type: "content_block_start", index, content_block: { type: "text", text: "", citations: [] } }]);
    for (const c of b.citations ?? []) {
      const citation = c.url
        ? { type: "web_search_result_location", cited_text: c.cited_text, url: c.url, title: c.title ?? null, encrypted_index: "x" }
        : { type: "char_location", cited_text: c.cited_text, document_index: 0, document_title: c.document_title ?? null, start_char_index: 0, end_char_index: 1 };
      events.push(["content_block_delta", { type: "content_block_delta", index, delta: { type: "citations_delta", citation } }]);
    }
    events.push(["content_block_delta", { type: "content_block_delta", index, delta: { type: "text_delta", text: b.text } }]);
    events.push(["content_block_stop", { type: "content_block_stop", index }]);
  });
  events.push(["message_delta", { type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: usage.output ?? 500, server_tool_use: { web_search_requests: usage.searches ?? 0 } } }]);
  events.push(["message_stop", { type: "message_stop" }]);
  const body = events.map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join("");
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

/** An OpenAI Responses answer: output text, and a count of web searches. */
export function openaiReply(text: string, usage: { input?: number; output?: number; searches?: number } = {}): Response {
  return jsonResponse({
    output: [
      ...Array.from({ length: usage.searches ?? 0 }, () => ({ type: "web_search_call" })),
      { type: "message", content: [{ type: "output_text", text, annotations: [] }] },
    ],
    usage: { input_tokens: usage.input ?? 1000, output_tokens: usage.output ?? 500 },
  });
}
