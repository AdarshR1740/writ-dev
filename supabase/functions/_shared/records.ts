// Writes the records a step leaves behind (a usage line, a history entry). A failed write never fails the step: it is tried
// twice, then logged and sent back to the web app as a warning (see warnings.ts).

import { admin } from "./supabase.ts";
import { logError } from "./log.ts";
import { addWarning, retryOnce } from "./warnings.ts";

export interface UsageRow {
  company_id: string;
  piece_id: string | null;
  user_id: string;
  task: string;
  task_type: string;
  provider: string;
  model: string;
  input_tokens: number | null;
  output_tokens: number | null;
  cost_usd: number | null;
}

/** Records one model call's usage. If it cannot be saved, the call's numbers go in the log and the warning, so the owner can add them. */
export async function insertUsage(row: UsageRow): Promise<void> {
  // The id is made here, so a retry after a lost answer cannot add the row twice (the second try finds the id and does nothing).
  const withId = { id: crypto.randomUUID(), ...row };
  const { error } = await retryOnce(() => admin.from("usage_events").upsert(withId, { onConflict: "id", ignoreDuplicates: true }));
  if (!error) return;
  // The numbers go in the log and in `detail`, not in the text: not every role may see costs (showCosts), and the writer
  // can do nothing with them. The owner reads them in the function log.
  const detail = { task: row.task, input_tokens: row.input_tokens, output_tokens: row.output_tokens, cost_usd: row.cost_usd };
  logError("usage_insert_failed", error, detail);
  addWarning({
    code: "usage_not_recorded",
    message: "This step worked, but its usage was not recorded, so the usage totals are low by one call.",
    detail,
  });
}

export interface EventRow {
  company_id: string;
  piece_id: string;
  actor: string | null;
  action: string;
  detail?: Record<string, unknown>;
}

/** Records one entry in the piece's history. If it cannot be saved, the writer is told the history has a gap. */
export async function insertEvent(row: EventRow): Promise<void> {
  const withId = { id: crypto.randomUUID(), ...row, detail: row.detail ?? {} };
  const { error } = await retryOnce(() => admin.from("piece_events").upsert(withId, { onConflict: "id", ignoreDuplicates: true }));
  if (!error) return;
  logError("event_insert_failed", error, { action: row.action, piece_id: row.piece_id });
  addWarning({
    code: "history_not_saved",
    message: "This step worked, but its entry could not be saved to the piece history, so the history has a gap. Do not run the step again for this.",
    detail: { action: row.action },
  });
}
