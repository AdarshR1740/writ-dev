import { formatCost } from "../../lib/format";
import { useShowCosts } from "../../lib/showCosts";
import { type FactFlag, type ProseFlag, type Section } from "../../lib/types";
import { AiAction, CopyButton } from "../ui";
import { type Recipe } from "../../lib/recipes";
import { WriteLikeRow } from "../WriteLike";
import { type CheckState, CheckStatus } from "./CheckStatus";
import { ContractResults } from "./ContractResults";

export interface GrammarFix {
  original: string;
  replacement: string;
  reason: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const PROSE_LABEL: Record<ProseFlag["kind"], string> = {
  fragment: "clipped",
  copied_note: "reads like a note",
  unexplained: "no reason given",
  jump: "no link",
};

/** Names one flag of one run, so ignoring it does not hide the same passage when a later run flags it again. */
export const proseKey = (section: Section, f: ProseFlag) => `${section.prose_check?.checked_at ?? ""}|${f.original}`;

/**
 * The "Reads well" flags still to look at: the passage is still in the text (once), its replacement is not there already
 * (a replacement often keeps the passage and adds the reason), and the writer has not dealt with it.
 */
export const openProseFlags = (section: Section, text: string, ignored: string[]): ProseFlag[] =>
  (section.prose_check?.flags ?? []).filter((f) => text.includes(f.original) && text.indexOf(f.original) === text.lastIndexOf(f.original) && !(f.replacement && text.includes(f.replacement)) && !ignored.includes(proseKey(section, f)));

/** The advisory checks under the text (grammar, facts, reads well, scope), the "write like me" row and the copy buttons. */
export function SectionChecks({ section, recipe, allSections, text, setText, unsaved, unchanged, lockedOut, fixes, setFixes, proseFlags, ignoreProse, setNote, onChanged, draftText, number }: {
  section: Section;
  recipe: Recipe;
  allSections: Section[];
  text: string;
  setText: (text: string) => void;
  unsaved: boolean;
  /** The text is what was saved, and nothing was saved since the checks ran. */
  unchanged: boolean;
  lockedOut: boolean;
  fixes: GrammarFix[] | null;
  setFixes: (fixes: GrammarFix[] | null) => void;
  /** The "Reads well" flags still open. */
  proseFlags: ProseFlag[];
  ignoreProse: (flag: ProseFlag) => void;
  setNote: (note: string | null) => void;
  onChanged: () => void;
  /** The whole piece as Markdown, for copying. */
  draftText: string;
  number: (id: string | null) => number;
}) {
  const showCosts = useShowCosts();
  const stateOf = (ran: boolean, rev: number | null | undefined): CheckState =>
    !ran ? "never" : unchanged && rev === section.content_rev ? "current" : "stale";
  const grammarState = stateOf(Boolean(section.grammar_check), section.grammar_check?.rev);
  const factState = stateOf(Boolean(section.fact_check), section.fact_check?.rev);
  const proseState = stateOf(Boolean(section.prose_check), section.prose_check?.rev);
  const contractState = stateOf(Boolean(section.contract_check), section.contract_check?.rev);
  const grammarFound = fixes?.length ?? section.grammar_check?.found ?? 0;
  const contractOpen = section.contract_check?.results.filter((r) => r.status !== "met").length ?? 0;
  return (
      <div className="checks" id="checks">
        <div className="check">
          <p className="small faint check-intro">The checks are advisory; you can still mark the section written.</p>
          <ul className="check-rows">
            {recipe.checks.grammar && <li>
              <div className="check-row">
                <strong title="Spelling, grammar and punctuation only. Never rewrites your sentences.">Grammar</strong>
                <CheckStatus state={grammarState} summary={grammarFound === 0 ? "no corrections" : plural(grammarFound, "suggestion", "suggestions")} />
                <AiAction<{ suggestions: GrammarFix[]; cost_usd: number | null }>
                  label={grammarState === "never" ? "Run" : "Run again"}
                  primary={false}
                  small
                  reasonAsTitle
                  disabled={!text.trim() || unsaved}
                  reason={!text.trim() ? "Write something first" : "Saving…"}
                  payload={{ task: "grammar_check", section_id: section.id, text }}
                  onDone={(r) => { setFixes(r.suggestions); setNote(r.suggestions.length ? null : (showCosts ? `No corrections needed (${formatCost(r.cost_usd)}).` : "No corrections needed.")); onChanged(); }}
                />
              </div>
              {fixes && fixes.length > 0 && (
                <ul className="fixes">
                  {fixes.map((f, i) => (
                    <li key={i}>
                      <span><del>{f.original}</del> → <ins>{f.replacement}</ins></span>
                      <span className="small faint">{f.reason}</span>
                      <span className="row" style={{ gap: 4 }}>
                        <button type="button" className="btn btn-small" disabled={!text.includes(f.original)} onClick={() => {
                          setText(text.replace(f.original, f.replacement));
                          setFixes(fixes.filter((_, j) => j !== i));
                        }}>Accept</button>
                        <button type="button" className="btn btn-quiet btn-small" onClick={() => setFixes(fixes.filter((_, j) => j !== i))}>Ignore</button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </li>}

            {recipe.checks.fact && <li>
              <div className="check-row">
                <strong title="Flags numbers and claims that don't match your approved research.">Facts</strong>
                <CheckStatus state={factState} summary={section.fact_check && section.fact_check.flags.length > 0 ? `${plural(section.fact_check.flags.length, "flag", "flags")} to look at` : "every claim matches"} />
                <AiAction label={factState === "never" ? "Run" : "Run again"} primary={false} small reasonAsTitle disabled={!text.trim() || unsaved}
                  reason={!text.trim() ? "Write something first" : "Saving…"}
                  payload={{ task: "fact_check", section_id: section.id }} onDone={onChanged} />
              </div>
              {section.fact_check && section.fact_check.flags.length > 0 && (
                <ul className="flags">
                  {section.fact_check.flags.map((f: FactFlag, i) => (
                    <li key={i}>
                      <span className={`tag ${f.kind === "mismatch" ? "flag" : ""}`}>{f.kind}</span>
                      <q>{f.sentence}</q>
                      <span className="small muted">{f.issue}{f.item_id ? ` See item [${number(f.item_id)}].` : ""}</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>}

            {recipe.checks.prose && <li>
              <div className="check-row">
                <strong title="Finds passages that read like planning notes: clipped lines, points with no reason, missing links. No score.">Reads well</strong>
                <CheckStatus state={proseState} summary={proseFlags.length > 0 ? `${plural(proseFlags.length, "passage", "passages")} to look at` : "nothing to look at"} />
                <AiAction label={proseState === "never" ? "Run" : "Run again"} primary={false} small reasonAsTitle disabled={!text.trim() || unsaved}
                  reason={!text.trim() ? "Write something first" : "Saving…"}
                  payload={{ task: "prose_check", section_id: section.id }} onDone={onChanged} />
              </div>
              {proseFlags.length > 0 && (
                <ul className="fixes">
                  {proseFlags.map((f) => (
                    <li key={f.original}>
                      <span className="tag">{PROSE_LABEL[f.kind]}</span>
                      {f.replacement ? <span><del>{f.original}</del> → <ins>{f.replacement}</ins></span> : <q>{f.original}</q>}
                      <span className="small faint">{f.issue}</span>
                      <span className="row" style={{ gap: 4 }}>
                        {f.replacement && <button type="button" className="btn btn-small" disabled={lockedOut}
                          onClick={() => { setText(text.replace(f.original, () => f.replacement)); ignoreProse(f); }}>Accept</button>}
                        <button type="button" className="btn btn-quiet btn-small" onClick={() => ignoreProse(f)}>Ignore</button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </li>}

            {recipe.checks.contract && recipe.contract.mode !== "off" && <li>
              <div className="check-row">
                <strong title="Checks that this section still delivers the points the piece's original scope assigned to it. No score.">Scope verification</strong>
                {section.expectation_ids.length > 0
                  ? <CheckStatus state={contractState} summary={contractOpen > 0 ? `${plural(contractOpen, "point", "points")} not fully covered` : "every point is covered"} />
                  : <span className="check-state">No scope points assigned</span>}
                <AiAction label={contractState === "never" ? "Run" : "Run again"} primary={false} small reasonAsTitle
                  disabled={!text.trim() || unsaved || section.expectation_ids.length === 0}
                  reason={section.expectation_ids.length === 0 ? "No scope points are assigned to this section" : !text.trim() ? "Write something first" : "Saving…"}
                  payload={{ task: "contract_check", section_id: section.id }} onDone={onChanged} />
              </div>
              {section.contract_check && <ContractResults results={section.contract_check.results} />}
            </li>}

            <WriteLikeRow sections={allSections} currentId={section.id} text={text} onApplyCurrent={setText} onChanged={onChanged}
              blocked={lockedOut ? "Someone else is editing this section" : unsaved ? "Saving your text…" : null} />

            <li>
              <div className="check-row polish">
                <strong title="Copies just the text, to polish in another AI tool. Paste the result back above and check numbers and names.">Polish in another tool</strong>
                <span className="row" style={{ flexWrap: "wrap" }}>
                  <CopyButton text={draftText} label="Copy entire draft" />
                  <CopyButton text={text} label="Copy this section" disabled={!text.trim()} title={!text.trim() ? "Write something first" : undefined} />
                </span>
              </div>
            </li>
          </ul>
        </div>


      </div>
  );
}
