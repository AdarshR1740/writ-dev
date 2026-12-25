import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { type ProseFlag, type Section } from "../../lib/types";
import { CHECK_NAMES, checkLabel, needsRun, openFactFlags, openFixes, scopeResults, type CheckName, type CheckNow } from "../../lib/checkFlags";
import { ErrorText, SourceRef, StopNotice } from "../ui";
import { ContractResults } from "./ContractResults";
import { type useChecks } from "./useChecks";

const PROSE_LABEL: Record<ProseFlag["kind"], string> = {
  fragment: "clipped",
  copied_note: "reads like a note",
  unexplained: "no reason given",
  jump: "no link",
};

/** What each check looks for, before its first run. */
const ABOUT: Record<CheckName, string> = {
  grammar: "Finds mistakes in spelling, grammar and punctuation. It never rewrites your sentences.",
  fact: "Finds numbers and claims that don't match your approved research.",
  prose: "Finds passages that read like planning notes: clipped lines, points with no reason, missing links.",
  contract: "Checks that the section still covers its points from the scope.",
};
const NOTHING_FOUND: Record<CheckName, string> = {
  grammar: "No corrections.",
  fact: "Every claim matches.",
  prose: "Nothing to look at.",
  contract: "Every point is covered.",
};

/** The checks under the text: one label for each, and the details of the one that is open. They only advise. */
export function SectionChecks({ section, text, setText, now, checks, proseFlags, ignoreProse, lockedOut, open, onOpen, number, onSource }: {
  section: Section;
  text: string;
  setText: (text: string) => void;
  /** The checks that the format has on, as they are now. */
  now: CheckNow[];
  checks: ReturnType<typeof useChecks>;
  /** The "Reads well" flags still open. */
  proseFlags: ProseFlag[];
  ignoreProse: (flag: ProseFlag) => void;
  /** Someone else is editing the section. */
  lockedOut: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
  number: (id: string | null) => number;
  /** Shows a source of the research, by its id. */
  onSource: (id: string) => void;
}) {
  const { run, failed, fixes, setFixes } = checks;
  const id = useId();
  const [shown, setShown] = useState<CheckName | null>(() => now.find((c) => c.open > 0)?.name ?? null);
  const card = useRef<HTMLElement>(null);
  const focusOn = (...choices: string[]) => {
    // Only when the button that had the focus is gone or off.
    const on = document.activeElement;
    if (on && on !== document.body && !on.matches(":disabled")) return;
    for (const c of choices) {
      const to = card.current?.querySelector<HTMLElement>(c);
      if (to) return to.focus();
    }
  };
  // A settled flag takes its buttons away. The keyboard then goes on to the flag that is in its place, or to the last one.
  const settled = useRef<number | null>(null);
  useEffect(() => {
    const at = settled.current;
    if (at === null) return;
    settled.current = null;
    focusOn(`.check-flags > :nth-child(${at + 1}) button:not(:disabled)`, ".check-flags > :last-child button:not(:disabled)", ".check-details button:not(:disabled)");
  });
  const settle = (at: number, how: () => void) => { settled.current = at; how(); };
  // The same for "Run all", which gives its place to "Stop", and back.
  const running = run !== null;
  const ranOnce = useRef(false);
  useEffect(() => {
    if (running) { ranOnce.current = true; focusOn(".checks-main"); }
    else if (ranOnce.current) focusOn(".checks-main:not(:disabled)", ".checks-fold");
  }, [running]);

  if (now.length === 0) return null;
  const off = lockedOut ? "Someone else is editing this section" : !text.trim() ? "Write something first" : null;
  const toRun = now.filter((c) => needsRun(c, c.name in failed)).map((c) => c.name);
  const allOff = off ?? (toRun.length === 0 ? "All checks are up to date" : null);
  const current = now.find((c) => c.name === shown);

  return (
    <section className="checks" aria-label="Checks" ref={card}>
      <div className="checks-head">
        <button type="button" className="checks-fold" aria-expanded={open} aria-controls={`${id}-body`} onClick={() => onOpen(!open)}>
          <span aria-hidden="true">{open ? "⌄" : "›"}</span> Checks
        </button>
        <span className="small muted">Advice only</span>
        <span className="spacer" />
        <span className="small muted" role="status">{run && (run.all ? `Running ${run.at} of ${run.total}…` : `Running ${CHECK_NAMES[run.name]}…`)}</span>
        {run ? <button type="button" className="btn btn-small checks-main" onClick={checks.stop}>Stop</button>
          : now.length > 1 && <button type="button" className="btn btn-small checks-main" disabled={allOff !== null} title={allOff ?? undefined} onClick={() => void checks.start(toRun, true)}>Run all</button>}
      </div>
      <div id={`${id}-body`} className="checks-body" hidden={!open}>
        <div className="check-labels">
          {now.map((c) => {
            const label = checkLabel(c, run?.name === c.name, c.name in failed);
            const look = label.startsWith("!") || c.name in failed;
            return (
              <button key={c.name} type="button" className={`check-label-button${look ? " look" : label.startsWith("✓") ? " fine" : ""}`}
                aria-expanded={shown === c.name} aria-controls={`${id}-details`} onClick={() => setShown(shown === c.name ? null : c.name)}>{label}</button>
            );
          })}
        </div>
        <div id={`${id}-details`} className="check-details" hidden={!current}>{current && detailsOf(current)}</div>
      </div>
      <ErrorText>{checks.error}</ErrorText>
      <StopNotice>{checks.notice}</StopNotice>
    </section>
  );

  function detailsOf(c: CheckNow) {
    const mine = run?.name === c.name;
    const results = scopeResults(section);
    const found = { grammar: fixes?.length || section.grammar_check?.found, fact: section.fact_check?.flags.length, prose: section.prose_check?.flags.length, contract: results.some((r) => r.status !== "met") }[c.name];
    const say = c.noPoints ? "No points from the scope are linked to this section."
      : c.state === "never" ? ABOUT[c.name]
      : c.lost > 0 ? `The ${c.lost === 1 ? "1 suggestion is" : `${c.lost} suggestions are`} not kept after you leave the section. Run it again to see ${c.lost === 1 ? "it" : "them"}.`
      : c.state === "stale" ? "Edited since the last check. Check again."
      : !found ? NOTHING_FOUND[c.name]
      : c.open === 0 ? "Nothing left to look at." : null;
    const why = c.noPoints ? "No points to check" : off ?? (run ? "Another check is running" : null);
    return (
      <>
        {!mine && <ErrorText>{failed[c.name]}</ErrorText>}
        {c.name === "contract" ? !c.noPoints && results.length > 0 && <ContractResults results={results} /> : flagsOf(c.name)}
        <div className="row">
          {say && <p className="small muted">{say}</p>}
          <span className="spacer" />
          {/* While its own check runs it only looks off, so it keeps the focus. */}
          <button type="button" className="btn btn-small" disabled={why !== null && !mine} aria-disabled={mine || undefined} title={mine ? undefined : why ?? undefined} onClick={() => void checks.start([c.name])}>
            {mine ? "Running…" : c.name in failed ? "Try again" : c.state === "never" ? "Run" : "Run again"}
          </button>
        </div>
      </>
    );
  }

  function flagsOf(name: CheckName) {
    const list = (rows: ReactNode[]) => rows.length > 0 && <ul className="check-flags">{rows}</ul>;
    if (name === "grammar") return list(openFixes(fixes, text).map((f, i) => (
      <Flag key={`${i}${f.original}`} words={<><del>{f.original}</del> → <ins>{f.replacement}</ins></>} issue={f.reason}>
        <button type="button" className="btn btn-small" disabled={lockedOut} onClick={() => settle(i, () => { setText(text.replace(f.original, () => f.replacement)); setFixes(fixes!.filter((x) => x !== f)); })}>Accept</button>
        <button type="button" className="btn btn-quiet btn-small" disabled={lockedOut} onClick={() => settle(i, () => setFixes(fixes!.filter((x) => x !== f)))}>Ignore</button>
      </Flag>
    )));
    if (name === "fact") return list(openFactFlags(section).map((f, i) => (
      <Flag key={i} tag={f.kind} words={<q>{f.sentence}</q>}
        issue={<>{f.issue}{number(f.item_id) > 0 && <> <SourceRef n={number(f.item_id)} onClick={() => onSource(f.item_id!)} /></>}</>} />
    )));
    return list(proseFlags.map((f, i) => (
      <Flag key={f.original} tag={PROSE_LABEL[f.kind]} words={f.replacement ? <><del>{f.original}</del> → <ins>{f.replacement}</ins></> : <q>{f.original}</q>} issue={f.issue}>
        {f.replacement && <button type="button" className="btn btn-small" disabled={lockedOut} onClick={() => settle(i, () => { setText(text.replace(f.original, () => f.replacement)); ignoreProse(f); })}>Accept</button>}
        <button type="button" className="btn btn-quiet btn-small" disabled={lockedOut} onClick={() => settle(i, () => ignoreProse(f))}>Ignore</button>
      </Flag>
    )));
  }
}

/** One thing to look at: the words in the text, what is wrong with them, and what can be done. */
function Flag({ tag, words, issue, children }: { tag?: string; words: ReactNode; issue: ReactNode; children?: ReactNode }) {
  return (
    <li>
      {tag && <span className="tag flag">{tag}</span>}
      <span className="check-words">{words}</span>
      <span className="small muted">{issue}</span>
      {children && <span className="row" style={{ gap: 4 }}>{children}</span>}
    </li>
  );
}
