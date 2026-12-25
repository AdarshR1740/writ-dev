import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { type ProseFlag } from "../../lib/types";
import { CHECK_NAMES, checkLabel, fixId, flagId, followUndo, needsRun, openFactFlags, openFixes, openProseFlags, scopeResults, type CheckName, type CheckNow } from "../../lib/checkFlags";
import { type RichEditorHandle } from "../RichEditor";
import { ErrorText, SourceRef, StopNotice } from "../ui";
import { ContractResults } from "./ContractResults";
import { shownWords, timesIn } from "../../lib/passages";
import { type useChecks } from "./useChecks";
import { type useIgnores } from "./useIgnores";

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
export function SectionChecks({ text, editor, now, checks, ignores, lockedOut, open, onOpen, number, onSource }: {
  text: string;
  /** The editor above, to show a passage and to put another in its place. */
  editor: RefObject<RichEditorHandle | null>;
  /** The checks that the format has on, as they are now. */
  now: CheckNow[];
  checks: ReturnType<typeof useChecks>;
  ignores: ReturnType<typeof useIgnores>;
  /** Someone else is editing the section. */
  lockedOut: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
  number: (id: string | null) => number;
  /** Shows a source of the research, by its id. */
  onSource: (id: string) => void;
}) {
  const { run, failed, fixes, setFixes } = checks;
  const { section, ignore } = ignores;
  const start = (names: CheckName[], all?: boolean) => { setStuck(false); ignores.clear(); void checks.start(names, all); };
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

  const [stuck, setStuck] = useState(false);
  /** Puts the suggested words in the text. Says so when that can't be done, and the flag stays. `then` gets the text before and after. */
  const accept = (at: number, f: { original: string; replacement: string }, then?: (before: string, after: string) => void) => settle(at, () => {
    const before = editor.current?.markdown() ?? "";
    const done = editor.current?.replace(f.original, f.replacement) ?? false;
    setStuck(!done);
    if (done) then?.(before, editor.current!.markdown());
  });
  useEffect(() => { setFixes((all) => followUndo(all, text)); }, [text, setFixes]);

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
          : now.length > 1 && <button type="button" className="btn btn-small checks-main" disabled={allOff !== null} title={allOff ?? undefined} onClick={() => start(toRun, true)}>Run all</button>}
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
      <ErrorText>{checks.error ?? ignores.problem}</ErrorText>
      <StopNotice>{checks.notice ?? ignores.note ?? (stuck && "This change can't be made for you here. Change the text yourself, or ignore the flag.")}</StopNotice>
    </section>
  );

  function detailsOf(c: CheckNow) {
    const mine = run?.name === c.name;
    const results = scopeResults(section);
    const found = { grammar: fixes?.length || section.grammar_check?.found, fact: section.fact_check?.flags.length, prose: section.prose_check?.flags.length, contract: results.some((r) => r.status !== "met") }[c.name];
    const check = c.name === "fact" || c.name === "prose" ? `${c.name}_check` as const : null;
    const ignored = check ? section[check]?.flags.filter((f) => f.ignored).length ?? 0 : 0;
    const say = c.noPoints ? "No points from the scope are linked to this section."
      : c.state === "never" ? ABOUT[c.name]
      : c.lost > 0 ? `The ${c.lost === 1 ? "1 suggestion is" : `${c.lost} suggestions are`} not kept after you leave the section. Run it again to see ${c.lost === 1 ? "it" : "them"}.`
      : c.state === "stale" ? "Edited since the last check. Check again."
      : !found ? NOTHING_FOUND[c.name]
      : c.open === 0 && ignored === 0 ? "Nothing left to look at." : null;
    const why = c.noPoints ? "No points to check" : off ?? (run ? "Another check is running" : null);
    return (
      <>
        {!mine && <ErrorText>{failed[c.name]}</ErrorText>}
        {c.name === "contract" ? !c.noPoints && results.length > 0 && <ContractResults results={results} /> : flagsOf(c)}
        {check && ignored > 0 && (
          <p className="small muted">{ignored} ignored <button type="button" className="link-button" disabled={lockedOut} onClick={() => settle(0, () => void ignore(check, null, false))}>Show again</button></p>
        )}
        <div className="row">
          {say && <p className="small muted">{say}</p>}
          <span className="spacer" />
          {/* While its own check runs it only looks off, so it keeps the focus. */}
          <button type="button" className="btn btn-small" disabled={why !== null && !mine} aria-disabled={mine || undefined} title={mine ? undefined : why ?? undefined} onClick={() => start([c.name])}>
            {mine ? "Running…" : c.name in failed ? "Try again" : c.state === "never" ? "Run" : "Run again"}
          </button>
        </div>
      </>
    );
  }

  function showButton(flag: string, gone = false) {
    return <button type="button" className="btn btn-quiet btn-small" disabled={gone} onClick={() => editor.current?.showFlag(flag)}>Show in text</button>;
  }

  function flagsOf({ name, state }: CheckNow) {
    const list = (rows: ReactNode[]) => rows.length > 0 && <ul className="check-flags">{rows}</ul>;
    if (name === "grammar") return list(openFixes(fixes, text).map((f, i) => (
      <Flag key={`${i}${f.original}`} words={changeOf(f)} issue={f.reason}>
        <button type="button" className="btn btn-small" disabled={lockedOut} onClick={() => accept(i, f, (before, after) => setFixes(fixes!.map((x) => (x === f ? { ...f, accepted: { before, after, on: true } } : x))))}>Accept</button>
        {showButton(fixId(f))}
        <button type="button" className="btn btn-quiet btn-small" disabled={lockedOut} onClick={() => settle(i, () => setFixes(fixes!.filter((x) => x !== f)))}>Ignore</button>
      </Flag>
    )));
    if (name === "fact") return list(openFactFlags(section).map((f, i) => {
      const gone = timesIn(text, f.sentence) === 0;
      return (
        <Flag key={f.index} tag={f.kind} words={<q>{shownWords(f.sentence)}</q>}
          issue={<>
            {f.issue}{number(f.item_id) > 0 && <> <SourceRef n={number(f.item_id)} onClick={() => onSource(f.item_id!)} /></>}
            {gone && <strong className="check-gone">{state === "current" ? "This sentence could not be found in the text." : "You changed this sentence. Run Facts again."}</strong>}
          </>}>
          {showButton(flagId("fact", f.index), gone)}
          <button type="button" className="btn btn-quiet btn-small" disabled={lockedOut} onClick={() => settle(i, () => void ignore("fact_check", f.index, true))}>Ignore</button>
        </Flag>
      );
    }));
    return list(openProseFlags(section, text).map((f, i) => (
      <Flag key={f.index} tag={PROSE_LABEL[f.kind]} words={f.replacement ? changeOf(f) : <q>{shownWords(f.original)}</q>} issue={f.issue}>
        {f.replacement && <button type="button" className="btn btn-small" disabled={lockedOut} onClick={() => accept(i, f)}>Accept</button>}
        {showButton(flagId("prose", f.index))}
        <button type="button" className="btn btn-quiet btn-small" disabled={lockedOut} onClick={() => settle(i, () => void ignore("prose_check", f.index, true))}>Ignore</button>
      </Flag>
    )));
  }
}

/** The words now and the words suggested. With the signs when only those differ, or the two would look the same. */
function changeOf({ original, replacement }: { original: string; replacement: string }) {
  const [from, to] = [shownWords(original), shownWords(replacement)];
  const same = from === to;
  return <><del>{same ? original : from}</del> → <ins>{same ? replacement : to}</ins></>;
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
