import { useEffect, useState } from "react";
import { callFunction, errorMessage, supabase } from "../../lib/supabase";
import { type Alignment, type Piece } from "../../lib/types";
import { useStoppable } from "../../lib/useStoppable";
import { ErrorText, StopButton } from "../ui";

type Basis = Alignment["basis"];

/**
 * The last alignment check of an outline, and running it again. Kept by the page and not by the strip, so that a check goes on
 * while the conversation covers the outline. `saved` changes each time the sections or the piece are loaded again.
 */
export function useAlignmentCheck(piece: Piece, saved: unknown, onChecked: () => void) {
  // The answer of the check that just ran, until the piece itself is loaded again with it.
  const [latest, setLatest] = useState<Alignment | null>(null);
  // Null until the database has answered. Then a result is never shown as current before that is known.
  const [basis, setBasis] = useState<Basis | "failed" | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { begin, stop, handleStop, notice } = useStoppable();
  const stored = piece.outline_alignment ?? null;
  const result = latest && (!stored || latest.checked_at > stored.checked_at) ? latest : stored;

  // The database says what the check would read now. The app, the server and the connector ask it the same way, so they agree.
  const at = result?.checked_at;
  useEffect(() => {
    if (!at) return;
    let gone = false;
    void supabase.rpc("outline_basis", { target_piece: piece.id }).then(({ data }) => { if (!gone) setBasis((data as Basis | null) ?? "failed"); });
    return () => { gone = true; };
  }, [at, piece, saved]);
  const known = !result || basis !== null;
  const unsure = basis === "failed";
  const outdated = !result || !basis || basis === "failed" ? null : basis.outline !== result.basis.outline ? "outline" as const : basis.scope !== result.basis.scope ? "scope" as const : null;

  /** `ready` takes the lock, or throws with the reason. */
  async function run(ready: () => Promise<void>) {
    setRunning(true);
    setError(null);
    try {
      const signal = begin();
      await ready();
      const { alignment } = await callFunction<{ alignment: Alignment }>("ai", { task: "alignment_check", piece_id: piece.id }, { signal });
      // Compared with a fresh answer only: the one from before belongs to the last result.
      setBasis(null);
      setLatest(alignment);
      onChecked();
    } catch (e) {
      if (!handleStop(e, "Stopped. If the check had already finished, its result shows after a reload.")) setError(errorMessage(e));
    } finally {
      setRunning(false);
    }
  }
  return { result, known, unsure, outdated, running, error, notice, run, stop };
}

const HEADING: Record<Alignment["verdict"], string> = { matches: "Matches your idea.", mostly: "Mostly matches your idea.", pulls_away: "Pulls away from your idea." };
const CORE: Record<NonNullable<Alignment["core_question"]>["status"], string> = {
  answered: "Answers the core question.", partly: "Partly answers the core question.", not_answered: "Does not answer the core question.",
};
const PART: Record<Alignment["skipped"][number], string> = { goal: "goal", core_question: "core question", points: "scope points" };
const listed = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/** "Checked against the idea and core question. This piece has no goal, so that was skipped." */
export function checkedAgainst(skipped: Alignment["skipped"]): string {
  const read = ["idea", ...(skipped.includes("core_question") ? [] : ["core question"]), ...(skipped.includes("points") ? [] : ["points"])];
  const missing = skipped.length === 0 ? "" : ` This piece has ${listed(skipped.map((s) => `no ${PART[s]}`))}, so ${skipped.length === 1 ? "that was" : "those were"} skipped.`;
  return `Checked against the ${listed(read)}.${missing}`;
}

/** Whether the outline still fits the idea. It only advises: it changes nothing and never blocks. */
export function AlignmentCheck({ check, confirmed, blocked, numberOf, onRun, onGo }: {
  check: ReturnType<typeof useAlignmentCheck>;
  /** A confirmed outline shows the last result, and cannot be checked. */
  confirmed: boolean;
  /** Why the check cannot run now, or null. */
  blocked: string | null;
  /** The number a section has on the page now, or undefined when it is gone. */
  numberOf: (sectionId: string) => number | undefined;
  onRun: () => void;
  onGo: (sectionId: string) => void;
}) {
  const { result, known, unsure, outdated, running, error, notice } = check;
  // What the writer chose, for this result and this state of it. Otherwise a result is open, and one that is out of date is closed.
  const state = `${result?.checked_at} ${outdated ? "old" : "new"}`;
  const [chosen, setChosen] = useState<{ state: string; open: boolean } | null>(null);
  const open = known && (chosen?.state === state ? chosen.open : !outdated);
  if (!result && confirmed) return null;

  const core = result?.core_question ?? null;
  const things = result ? result.problems.length + (core && core.status !== "answered" ? 1 : 0) : 0;
  const heading = !result ? "Does the outline match your idea and answer the core question?"
    : !known ? "Loading the last check…"
    : outdated ? `Out of date. ${outdated === "outline" ? "The outline" : "The scope or brief"} changed after this check.`
    : `${HEADING[result.verdict]}${things ? ` ${things} ${things === 1 ? "thing" : "things"} to look at.` : ""}`;
  const tone = !result || !known || unsure ? "" : outdated || result.verdict !== "matches" ? " warn" : " ok";

  return (
    <section className="align-check" aria-label="Alignment check">
      <div className="align-head">
        {running ? (
          <>
            <span className="align-ring" aria-hidden="true" />
            <span role="status">Checking the outline against your idea…</span>
            <span className="spacer" />
            <StopButton onClick={check.stop} />
          </>
        ) : (
          <>
            <span className={`align-dot${tone}`} aria-hidden="true" />
            <span role="status" className={result && known && !outdated ? "align-verdict" : undefined}>{heading}</span>
            <span className="spacer" />
            {!confirmed && <button type="button" className="btn btn-small" disabled={blocked !== null} title={blocked ?? undefined} onClick={onRun}>{result ? "Check again" : "Check alignment"}</button>}
            {result && known && (
              <button type="button" className="btn btn-quiet btn-small btn-icon" aria-expanded={open} aria-label="Details of the check" title={open ? "Hide the details" : "Show the details"}
                onClick={() => setChosen({ state, open: !open })}><span aria-hidden="true">{open ? "⌃" : "⌄"}</span></button>
            )}
          </>
        )}
      </div>
      {!running && notice && <p className="small muted align-note" role="status">{notice}</p>}
      {!running && error && <div className="align-note"><ErrorText>{error}</ErrorText></div>}
      {result && open && !running && (
        <div className="align-body">
          <ul>
            {core && (
              <li>
                <Mark ok={core.status === "answered"} />
                <span className="align-text"><strong>{CORE[core.status]}</strong> {core.text}</span>
              </li>
            )}
            {result.problems.map((p, i) => {
              const n = numberOf(p.section_id);
              return (
                <li key={i}>
                  <Mark ok={false} />
                  <span className="align-text"><strong>{/[.!?]$/.test(p.title) ? p.title : `${p.title}.`}</strong> {p.text}</span>
                  {n !== undefined && <button type="button" className="btn btn-small" onClick={() => onGo(p.section_id)}>Go to section {n}</button>}
                </li>
              );
            })}
          </ul>
          {unsure && <p className="small muted">Writ could not find out whether anything changed after this check.</p>}
          <p className="small muted">{checkedAgainst(result.skipped)}</p>
        </div>
      )}
    </section>
  );
}

const Mark = ({ ok }: { ok: boolean }) => <span className={`mark ${ok ? "ok" : "warn"}`} aria-hidden="true">{ok ? "✓" : "!"}</span>;
