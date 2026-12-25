import { useEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { errorMessage, supabase } from "../../lib/supabase";
import { must } from "../../lib/useLoad";
import { countWords } from "../../lib/wordCount";
import { type Expectation, type Piece, type ResearchItem, type Section } from "../../lib/types";
import { ClearButton, ErrorText, useCopy } from "../ui";
import { GrowTextarea } from "../GrowTextarea";
import { type MenuItem } from "../MoreMenu";
import { type Recipe } from "../../lib/recipes";
import { headingLine } from "../../lib/assemble";
import { SourceLinks } from "../Links";
import { RichEditor, type RichEditorHandle } from "../RichEditor";
import { RevisePanel } from "../Revise";
import { useEditLock, withShortLock } from "../../lib/locks";
import { headingRule } from "../../lib/headingRule";
import { LockBanner } from "../LockBanner";
import { ContractResults } from "./ContractResults";
import { SectionPanel } from "./SectionPanel";
import { SectionAim, SectionHead, type SectionPlace } from "./SectionHead";
import { SectionChecks } from "./SectionChecks";
import { useDeleteSection } from "./useDeleteSection";
import { checksNow, openProseFlags, proseKey, toLookAt } from "../../lib/checkFlags";
import { WriteLikeCard } from "../WriteLike";
import { useChecks } from "./useChecks";
import { useSectionText, type SavedText } from "./useSectionText";

export function Writer({ piece, section, recipe, place, owed, items, panel, onPanel, onPeek, onChanged, onSaved, onWritten, onReopened, onDeleted, onLookAt, onBusyChange, flushRef, allSections }: {
  piece: Piece;
  section: Section;
  recipe: Recipe;
  place: SectionPlace;
  /** The points of the scope this section covers. */
  owed: Expectation[];
  /** The approved research, or null while it loads. */
  items: ResearchItem[] | null;
  /** "Points and sources": not there when it has nothing to show, and beside the text or under it when it is open. */
  panel: "none" | "closed" | "beside" | "below";
  onPanel: (open: boolean) => void;
  /** Opens the panel in this section only, to show a source. */
  onPeek: () => void;
  /** Loads the piece again, and says whether the sections could be loaded. */
  onChanged: () => Promise<boolean>;
  onSaved: (saved: SavedText) => void;
  /** The section was marked written, or reopened. */
  onWritten: () => Promise<void>;
  onReopened: () => Promise<void>;
  onDeleted: () => void;
  /** Told how many flags are still to look at, as the text and the results change. Null when the section closes. */
  onLookAt: (count: number | null) => void;
  /** The section is being marked written or reopened: nothing else may be opened, so that a failure is seen. */
  onBusyChange: (busy: boolean) => void;
  /** Holds the function that saves the text now, while this section is open. */
  flushRef: RefObject<(() => Promise<void>) | null>;
  allSections: Section[];
}) {
  // "Reads well" flags the writer accepted or ignored. Kept while this section is open.
  const [ignoredProse, setIgnoredProse] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panelOpen = panel === "beside" || panel === "below";
  const panelButton = useRef<HTMLButtonElement>(null);
  // The source asked for by its number. The panel then opens on it.
  const [source, setSource] = useState<{ id: string } | null>(null);
  const showSource = (id: string) => { setSource({ id }); if (!panelOpen) onPeek(); };
  const togglePanel = (open: boolean) => { setSource(null); onPanel(open); };
  const [clearOpen, setClearOpen] = useState(false);
  // Revising from feedback: the panel, and the editor's handle (to read the selection or the part the cursor is in).
  const [reviseOpen, setReviseOpen] = useState(false);
  const editorRef = useRef<RichEditorHandle>(null);
  const checksRef = useRef<HTMLDivElement>(null);
  const [checksOpen, setChecksOpen] = useState(true);
  const { copied, copy } = useCopy();
  const deletion = useDeleteSection({ piece, section, allSections, onDeleted });
  // The heading above the text, saved when you leave the box: the section's own (its H2, or H3 for a sub-heading), or the
  // piece's title (the H1) when the format is one section.
  const rule = headingRule(recipe.outline.mode, section.level);
  const isTitle = rule.title === "H1";
  const savedHeading = isTitle ? piece.title : section.heading;
  const [heading, setHeading] = useState(savedHeading);
  useEffect(() => setHeading(savedHeading), [savedHeading]);
  // A one-section piece whose section was headed differently from its title: the export would print both.
  const twoTitles = isTitle && section.heading.trim().toLowerCase() !== piece.title.trim().toLowerCase();
  const written = section.status === "written";
  // One person (or one Claude) at a time writes a section. The lock is taken on the first edit.
  const lock = useEditLock(piece.id, "section", section.id, !written);
  const lockedOut = lock.other !== null;
  const { text, setText, unsaved, saving, conflict, takeTheirs, keepMine, save, flush, clear } = useSectionText({ section, written, lock, onSaved, onError: setError });
  useEffect(() => {
    flushRef.current = flush;
    return () => { flushRef.current = null; };
  });
  const number = (id: string | null) => (id ? (items ?? []).findIndex((i) => i.id === id) + 1 : 0);

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    onBusyChange(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  }

  const words = countWords(text);
  const saveStatus = saving ? "saving…" : unsaved ? "unsaved" : "saved";

  async function saveHeading(value: string) {
    const h = value.trim();
    if (!h) { setHeading(savedHeading); return; }
    try {
      // The title belongs to the outline step's lock. The section keeps the same words, so the export knows not to repeat it.
      if (isTitle && h !== piece.title) {
        await withShortLock(piece.id, "outline", async () => must(await supabase.from("pieces").update({ title: h }).eq("id", piece.id).select("id")));
      }
      if (h !== section.heading) must(await supabase.from("piece_sections").update({ heading: h }).eq("id", section.id).select("id"));
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
      setHeading(savedHeading);
      onChanged(); // the title may have been saved before the section's heading failed: show what is saved now
    }
  }

  const checks = useChecks({ sectionId: section.id, written, save, onChanged });
  const { fixes } = checks;
  const openProse = openProseFlags(section, text, ignoredProse);
  // Open flags from the checks, counted where the writer is looking. A written section has nothing left to look at.
  const toLook = written ? 0 : toLookAt(section, text, recipe, { fixes, ignored: ignoredProse });
  useEffect(() => onLookAt(toLook), [toLook]);
  useEffect(() => () => onLookAt(null), []);

  /** Opens the checks if they are folded, then goes there. */
  function showChecks() {
    flushSync(() => setChecksOpen(true));
    checksRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // The whole piece as Markdown for copying, with this section's text as it is now (including unsaved typing).
  const draftText = [`# ${piece.title}`, ...allSections.map((s) => `${isTitle && !twoTitles ? "" : `${headingLine(s)}\n\n`}${(s.id === section.id ? text : s.content).trim() || "(not written yet)"}`)].join("\n\n");

  const nothingToClear = !text.trim() && !section.content.trim() && !section.ai_draft;
  const clearOff = lockedOut ? "Someone else is editing this section" : nothingToClear ? "The section is already empty" : null;
  const menu: MenuItem[] = [
    { label: copied === "section" ? "Copied" : "Copy this section", keepOpen: true, disabled: !text.trim(), title: !text.trim() ? "Write something first" : undefined, onSelect: () => void copy(text, "section") },
    { label: copied === "draft" ? "Copied" : "Copy entire draft", keepOpen: true, onSelect: () => void copy(draftText, "draft") },
    ...(written ? [] : [{ label: "Clear text…", danger: true, disabled: clearOff !== null, title: clearOff ?? undefined, onSelect: () => setClearOpen(true) }]),
    ...deletion.items,
  ];

  return (
    <div className={`writer-page${panelOpen ? ` ${panel}` : ""}`}>
      <section className="doc-surface fit writer" aria-label="Your writing">
        <SectionHead place={place} toLookAt={toLook} onLook={showChecks} menu={menu}>
          {!written && !lockedOut && recipe.writing.ai_draft && text.trim() && (
            <button type="button" className="btn btn-small" aria-expanded={reviseOpen} onClick={() => setReviseOpen((o) => !o)}>Revise</button>
          )}
          {panel !== "none" && <button ref={panelButton} type="button" className={`btn btn-small${panelOpen ? " on" : ""}`} aria-expanded={panelOpen} onClick={() => togglePanel(!panelOpen)}>Points and sources</button>}
        </SectionHead>
        {deletion.dialog}
        {!written && (
          <ClearButton what="this section's text" label="Clear text" hideButton open={clearOpen} onOpenChange={setClearOpen}
            consequence="Everything written in this section is removed, including the AI draft it started from. Its talking points and sources stay, so you can start again."
            onConfirm={async () => {
              if (!(await lock.ensure())) throw new Error("Someone else is editing this section. Take over from the banner to continue.");
              // The checks described the old text, so they go with it.
              await clear(async () => must<Partial<Section>[]>(await supabase.from("piece_sections")
                .update({ content: "", ai_draft: null, grammar_check: null, fact_check: null, prose_check: null, contract_check: null }).eq("id", section.id).select("content_rev"))[0]?.content_rev);
              checks.setFixes(null);
              setReviseOpen(false);
              void onChanged();
            }} />
        )}
        {reviseOpen && !written && (
          <div className="writer-note">
            <RevisePanel sectionId={section.id} text={text} editor={editorRef} onApply={setText} onClose={() => setReviseOpen(false)} />
          </div>
        )}
        {conflict !== null && (
          <div className="writer-note">
            <div className="notice row" role="alert" style={{ alignItems: "center", flexWrap: "wrap" }}>
              <span className="small"><strong>This section changed while you were editing.</strong> Someone else saved a different version. Your latest edits are not saved yet.</span>
              <span className="spacer" />
              <button type="button" className="btn btn-small" onClick={() => { takeTheirs(); onChanged(); }}>Use the saved version</button>
              <button type="button" className="btn btn-quiet btn-small" onClick={keepMine}>Keep my version</button>
            </div>
          </div>
        )}
        {lock.other && (
          <div className="writer-note">
            <LockBanner holder={lock.other} what="this section" unsaved={unsaved} problem={lock.problem} onTakeOver={() => void lock.takeOver()} />
          </div>
        )}
        {twoTitles && !lockedOut && (
          <div className="writer-note">
            <div className="notice row" style={{ alignItems: "center", flexWrap: "wrap" }}>
              <span className="small"><strong>This piece has two titles.</strong> The export shows both: “{piece.title}” and “{section.heading}”. {written ? "Reopen the section to choose one." : "Which one do you want to keep?"}</span>
              {!written && <>
                <span className="spacer" />
                <button type="button" className="btn btn-small" onClick={() => void saveHeading(piece.title)}>Keep the first</button>
                <button type="button" className="btn btn-small" onClick={() => void saveHeading(section.heading.slice(0, 200))}>Keep the second</button>
              </>}
            </div>
          </div>
        )}
        {/* It starts as the outline's heading (or the piece's title) and can be changed. A title holds 200 characters at most. */}
        <div className="section-title">
          <GrowTextarea value={heading} readOnly={written || lockedOut} maxLength={isTitle ? 200 : 300}
            // One line, however it wraps: a line break pasted in becomes a space.
            onChange={(e) => setHeading(e.target.value.replace(/\s*\n\s*/g, " "))}
            onBlur={() => { if (heading.trim() !== savedHeading) void saveHeading(heading); }}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.blur(); } }}
            placeholder={isTitle ? "Title" : "Section heading"} aria-label={isTitle ? "Title (H1)" : `Section heading (${rule.title})`} />
          <SectionAim section={section} owed={owed} showPoints={!panelOpen} />
        </div>
        {/* Paused while it is being marked written: letters typed then could not be saved any more. */}
        <RichEditor value={text} onChange={setText} readOnly={written || lockedOut} paused={busy} label="Section text" status={saveStatus} headings={rule.inside} handleRef={editorRef}
          placeholder={recipe.outline.mode === "beats" ? "Write the post in your own words, from the beats and sources." : "Write this section in your own words, from the talking points and sources."} />
        <div className="writer-foot">
          <ErrorText>{error}</ErrorText>
          <div className="writer-bar">
            <span className="small muted">{words} {words === 1 ? "word" : "words"}</span>
            {section.ai_draft && <span className="tag">Started from an AI draft</span>}
            <span className="spacer" />
            {written && <span className="tag ok">Written</span>}
            {written ? (
              <button type="button" className="btn btn-small" disabled={busy} onClick={() => act(async () => {
                must(await supabase.from("piece_sections").update({ status: "writing" }).eq("id", section.id).select("id"));
                await onReopened();
              })}>Reopen</button>
            ) : (
              <button type="button" className="btn btn-small btn-primary" disabled={busy || !text.trim()} onClick={() => act(async () => {
                await flush();
                const { error: err } = await supabase.rpc("complete_section", { target_section: section.id });
                if (err) throw err;
                await onWritten();
              })}>{allSections.length === 1 ? "Mark as written" : "Mark section written"}</button>
            )}
          </div>
        </div>
      </section>
      {panelOpen && (
        <SectionPanel section={section} owed={owed} items={items} source={source} onSource={showSource}
          onClose={() => { togglePanel(false); panelButton.current?.focus(); }} />
      )}
      <div className="writer-under">
      {!written && (
        <div ref={checksRef} className="scroll-stop">
          <SectionChecks section={section} text={text} setText={setText} now={checksNow(section, text, recipe, { fixes, ignored: ignoredProse })} checks={checks}
            proseFlags={openProse} ignoreProse={(f) => setIgnoredProse((all) => [...all, proseKey(section, f)])}
            lockedOut={lockedOut} open={checksOpen} onOpen={setChecksOpen} number={number} onSource={showSource} />
        </div>
      )}
      <SourceLinks text={text} items={items} disabled={written || lockedOut} onChange={setText} />
      {!written && (
        <WriteLikeCard sections={allSections} currentId={section.id} text={text} onApplyCurrent={setText} onChanged={onChanged}
          blocked={lockedOut ? "Someone else is editing this section" : unsaved ? "Saving your text…" : null} />
      )}
      {written && section.contract_check && (
        <details className="fold-card">
          <summary>Scope results</summary>
          <ContractResults results={section.contract_check.results} />
        </details>
      )}
      </div>
    </div>
  );
}
