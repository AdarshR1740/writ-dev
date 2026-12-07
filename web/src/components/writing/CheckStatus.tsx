import { type Section } from "../../lib/types";

/** The state of one check against the text as it is now. A tick shows only while the text is unchanged since the check. */
export type CheckState = "never" | "current" | "stale";

export function CheckStatus({ state, summary }: { state: CheckState; summary?: string }) {
  if (state === "current") {
    return <span className="check-state current"><span aria-hidden="true">✓</span> Checked{summary ? `: ${summary}` : ""}</span>;
  }
  if (state === "stale") return <span className="check-state stale">Edited since the last check. Check again.</span>;
  return <span className="check-state">Not checked yet</span>;
}

export const STATUS_LABEL: Record<Section["status"], string> = {
  research: "Research",
  brief: "Brief",
  writing: "Writing",
  written: "Written",
};
