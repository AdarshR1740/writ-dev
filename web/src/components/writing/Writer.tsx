import { useEffect, useRef, useState } from "react";
import { errorMessage, supabase } from "../../lib/supabase";
import { must } from "../../lib/useLoad";
import { countWords } from "../../lib/wordCount";
import { type Piece, type Section } from "../../lib/types";
import { ClearButton, ErrorText } from "../ui";
import { type Recipe } from "../../lib/recipes";
import { headingLine } from "../../lib/assemble";
import { SourceLinks } from "../Links";
import { RichEditor, type RichEditorHandle } from "../RichEditor";
import { RevisePanel } from "../Revise";
import { useEditLock, withShortLock } from "../../lib/locks";
import { headingRule } from "../../lib/headingRule";
import { LockBanner } from "../LockBanner";
import { isDeleting } from "../../lib/deleting";
import { ContractResults } from "./ContractResults";
import { SectionRail, type AboutSection } from "./SectionRail";
import { openProseFlags, proseKey, SectionChecks, type GrammarFix } from "./SectionChecks";
import { itemScope, useItems } from "./useItems";

export function Writer({ piece, section, recipe, onChanged, onNext, nextDisabled, allSections, about }: { /** Set for a piece's only section: shown in the points panel. */ about?: AboutSection; piece: Piece; section: Section; recipe: Recipe; onChanged: () => void; onNext?: () => void; nextDisabled?: boolean; allSections: Section[] }) {
  const [text, setText] = useState(section.content);
  const [savedText, setSavedText] = useState(section.content);
  const [saving, setSaving] = useState(false);
  const [fixes, setFixes] = useState<GrammarFix[] | null>(null);
  // "Reads well" flags the writer accepted or ignored. Kept while this section is open.
  const [ignoredProse, setIgnoredProse] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // The talking points and sources beside the editor. Once the AI has written the section they are tucked away by default,
  // so the text has the whole width; they are one click away.
  // The choice is remembered per piece (in this browser) once the writer makes it.
  const railKey = `writ.rail.${piece.id}`;
  const [railOpen, setRailOpenState] = useState(() => {
    try {
      const saved = localStorage.getItem(railKey);
      if (saved === "open") return true;
      if (saved === "closed") return false;
    } catch { /* storage unavailable: use the default */ }
    return !section.ai_draft;
  });
  const setRailOpen = (open: boolean) => {
    setRailOpenState(open);
    try { localStorage.setItem(railKey, open ? "open" : "closed"); } catch { /* not remembered */ }
  };
  const [moreOpen, setMoreOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  // Revising from feedback: the panel, and the editor's handle (to read the selection or the part the cursor is in).
  const [reviseOpen, setReviseOpen] = useState(false);
  const editorRef = useRef<RichEditorHandle>(null);
  // The heading above the text, saved when you leave the box: the section's own (its H2, or H3 for a sub-heading), or the
  // piece's title (the H1) when the format is one section.
  const rule = headingRule(recipe.outline.mode, section.level);
  const isTitle = rule.title === "H1";
  const savedHeading = isTitle ? piece.title : section.heading;
  const [heading, setHeading] = useState(savedHeading);
  useEffect(() => setHeading(savedHeading), [savedHeading]);
  // A one-section piece whose section was headed differently from its title: the export would print both.
  const twoTitles = isTitle && section.heading.trim().toLowerCase() !== piece.title.trim().toLowerCase();
  // How many times the text has been saved since this copy of the section was loaded. A check is tied to
  // the revision it ran on, so any save after that means the check no longer describes the text.
  const [saves, setSaves] = useState({ rev: section.content_rev, n: 0 });
  const { data: items } = useItems(piece.id, itemScope(recipe, section.id));
  const timer = useRef<number | null>(null);
  // Bumped when the text is cleared, so an autosave already under way doesn't write the old text back.
  const clearedAt = useRef(0);
  const written = section.status === "written";
  // One person (or one Claude) at a time writes a section. The lock is taken on the first edit.
  const lock = useEditLock(piece.id, "section", section.id, !written);
  const lockedOut = lock.other !== null;
  // Someone saved different text while this tab was open (the server's version is kept here): the writer chooses which to keep.
  const [conflict, setConflict] = useState<string | null>(null);
  async function serverContent(): Promise<string | null> {
    const { data: row } = await supabase.from("piece_sections").select("content").eq("id", section.id).single();
    return row ? (row.content as string) : null;
  }
  useEffect(() => {
    if (text !== savedText && !written) void lock.ensure();
  }, [text]);
  const number = (id: string | null) => (id ? (items ?? []).findIndex((i) => i.id === id) + 1 : 0);

  // Autosave a moment after typing stops.
  useEffect(() => {
    if (text === savedText || lock.other || conflict !== null) return;
    if (timer.current) window.clearTimeout(timer.current);
    const startedAt = clearedAt.current;
    timer.current = window.setTimeout(async () => {
      if (isDeleting(section.piece_id)) return;
      // Someone else may have taken the section since the last edit: then nothing is saved, and the banner says why.
      if (!(await lock.ensure())) return;
      if (isDeleting(section.piece_id)) return;
      const server = await serverContent();
      if (clearedAt.current !== startedAt) return;
      if (server !== null && server !== savedText) { setConflict(server); return; }
      setSaving(true);
      const { error: err } = await supabase.from("piece_sections").update({ content: text }).eq("id", section.id);
      setSaving(false);
      if (err) { if (!isDeleting(section.piece_id)) setError(err.message); }
      else {
        setSavedText(text);
        setSaves((s) => ({ rev: section.content_rev, n: (s.rev === section.content_rev ? s.n : 0) + 1 }));
      }
    }, 900);
    return () => { if (timer.current) window.clearTimeout(timer.current); };
  }, [text, savedText, section.id, lock.other, conflict]);

  async function flush() {
    if (text === savedText) return;
    if (!(await lock.ensure())) throw new Error("Someone else is editing this section. Take over from the banner to save your changes.");
    const server = await serverContent();
    if (server !== null && server !== savedText) { setConflict(server); throw new Error("This section changed while you were editing. Choose which version to keep in the banner above the text."); }
    must(await supabase.from("piece_sections").update({ content: text }).eq("id", section.id).select("id"));
    setSavedText(text);
    setSaves((s) => ({ rev: section.content_rev, n: (s.rev === section.content_rev ? s.n : 0) + 1 }));
  }

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const words = countWords(text);
  const unsaved = text !== savedText;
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

  // A tick shows only while the text is exactly what the check ran on.
  const unchanged = text === section.content && !(saves.rev === section.content_rev && saves.n > 0);
  const openProse = openProseFlags(section, text, ignoredProse);
  // Open flags from the checks, counted where the writer is looking.
  const flagCount = (fixes?.length ?? 0) + (section.fact_check?.flags.length ?? 0) + openProse.length
    + (section.contract_check?.results.filter((r) => r.status !== "met").length ?? 0);

  // The whole piece as Markdown for copying, with this section's text as it is now (including unsaved typing).
  const draftText = [`# ${piece.title}`, ...allSections.map((s) => `${isTitle && !twoTitles ? "" : `${headingLine(s)}\n\n`}${(s.id === section.id ? text : s.content).trim() || "(not written yet)"}`)].join("\n\n");

  const hasSide = Boolean(section.points) || (section.brief ?? []).length > 0 || (section.structure ?? []).length > 0 || (items ?? []).length > 0
    || Boolean(about?.purpose) || (about?.owed.length ?? 0) > 0;

  return (
    <div className={`workbench${railOpen && hasSide ? "" : " no-rail"}`}>
      <div className="stack-lg">
        <section className="doc-surface fit" aria-label="Your writing">
          <header>
            <strong>Write</strong>
            {section.ai_draft && <span className="tag flag">started from an AI draft</span>}
            {written && <span className="tag ok">Written</span>}
            {!written && flagCount > 0 && (
              <a href="#checks" className="tag flag flag-jump" onClick={(e) => { e.preventDefault(); document.getElementById("checks")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>
                {flagCount} to look at ↓
              </a>
            )}
            <span className="spacer" />
            {!written && !lockedOut && recipe.writing.ai_draft && text.trim() && (
              <button type="button" className="btn btn-small" aria-expanded={reviseOpen} onClick={() => setReviseOpen((o) => !o)}>Revise</button>
            )}
            {hasSide && (
              <button type="button" className="btn btn-small" aria-expanded={railOpen} onClick={() => setRailOpen(!railOpen)}>
                {railOpen ? "Hide points and sources" : "Show points and sources"}
              </button>
            )}
            {!written && (
              <span className="more-menu" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setMoreOpen(false); }}
                onKeyDown={(e) => { if (e.key === "Escape") setMoreOpen(false); }}>
                <button type="button" className="btn btn-quiet btn-small" aria-haspopup="menu" aria-expanded={moreOpen} aria-label="More actions" title="More actions" onClick={() => setMoreOpen((o) => !o)}>…</button>
                {moreOpen && (
                  <div className="more-menu-list" role="menu">
                    <button type="button" role="menuitem" className="btn btn-quiet btn-small btn-danger" onMouseDown={(e) => e.preventDefault()}
                      disabled={lockedOut || (!text.trim() && !section.content.trim() && !section.ai_draft)}
                      title={lockedOut ? "Someone else is editing this section" : !text.trim() && !section.content.trim() && !section.ai_draft ? "The section is already empty" : undefined}
                      onClick={() => { setMoreOpen(false); setClearOpen(true); }}>Clear text…</button>
                  </div>
                )}
              </span>
            )}
            {!written && (
              <ClearButton what="this section's text" label="Clear text" hideButton open={clearOpen} onOpenChange={setClearOpen}
                consequence="Everything written in this section is removed, including the AI draft it started from. Its talking points and sources stay, so you can start again."
                disabledReason={lockedOut ? "Someone else is editing this section" : !text.trim() && !section.content.trim() && !section.ai_draft ? "The section is already empty" : null}
                onConfirm={async () => {
                  if (!(await lock.ensure())) throw new Error("Someone else is editing this section. Take over from the banner to continue.");
                  clearedAt.current += 1;
                  if (timer.current) window.clearTimeout(timer.current);
                  // The checks described the old text, so they go with it.
                  must(await supabase.from("piece_sections").update({ content: "", ai_draft: null, grammar_check: null, fact_check: null, prose_check: null, contract_check: null }).eq("id", section.id).select("id"));
                  setText("");
                  setSavedText("");
                  setConflict(null);
                  setReviseOpen(false);
                  onChanged();
                }} />
            )}
          </header>
          {reviseOpen && !written && (
            <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--rule)" }}>
              <RevisePanel sectionId={section.id} text={text} editor={editorRef} onApply={setText} onClose={() => setReviseOpen(false)} />
            </div>
          )}
          {conflict !== null && (
            <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--rule)" }}>
              <div className="notice row" role="alert" style={{ alignItems: "center", flexWrap: "wrap" }}>
                <span className="small"><strong>This section changed while you were editing.</strong> Someone else saved a different version. Your latest edits are not saved yet.</span>
                <span className="spacer" />
                <button type="button" className="btn btn-small" onClick={() => { setText(conflict); setSavedText(conflict); setConflict(null); onChanged(); }}>Use the saved version</button>
                <button type="button" className="btn btn-quiet btn-small" onClick={() => { setSavedText(conflict); setConflict(null); }}>Keep my version</button>
              </div>
            </div>
          )}
          {lock.other && (
            <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--rule)" }}>
              <LockBanner holder={lock.other} what="this section" unsaved={text !== savedText} problem={lock.problem} onTakeOver={() => void lock.takeOver()} />
            </div>
          )}
          {twoTitles && !lockedOut && (
            <div style={{ padding: "14px 20px 0" }}>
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
          <div className="section-h2">
            <span className="section-h2-tag" aria-hidden="true">{rule.title}</span>
            <input type="text" value={heading} readOnly={written || lockedOut} maxLength={isTitle ? 200 : 300} onChange={(e) => setHeading(e.target.value)}
              onBlur={() => { if (heading.trim() !== savedHeading) void saveHeading(heading); }}
              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
              placeholder={isTitle ? "Title" : "Section heading"} aria-label={isTitle ? "Title (H1)" : `Section heading (${rule.title})`} />
          </div>
          <RichEditor value={text} onChange={setText} readOnly={written || lockedOut} label="Section text" status={saveStatus} headings={rule.inside} handleRef={editorRef}
            placeholder={recipe.outline.mode === "beats" ? "Write the post in your own words, from the beats and sources." : "Write this section in your own words, from the talking points and sources."} />
          <div className="writer-bar">
            <span className="small faint">{words} words · {saveStatus}</span>
            <span className="spacer" />
            {written ? (
              <button type="button" className="btn btn-small" disabled={busy} onClick={() => act(async () => {
                must(await supabase.from("piece_sections").update({ status: "writing" }).eq("id", section.id).select("id"));
                onChanged();
              })}>Reopen</button>
            ) : (
              <button type="button" className="btn btn-small btn-primary" disabled={busy || !text.trim()} onClick={() => act(async () => {
                await flush();
                const { error: err } = await supabase.rpc("complete_section", { target_section: section.id });
                if (err) throw err;
                onChanged();
              })}>{allSections.length === 1 ? "Mark as written" : "Mark section written"}</button>
            )}
            {onNext && <button type="button" className="btn btn-quiet btn-small" disabled={nextDisabled || unsaved || saving} title={unsaved || saving ? "Saving your text first" : undefined} onClick={onNext}>Next section →</button>}
          </div>
        </section>
        <SourceLinks text={text} items={items} disabled={written || lockedOut} onChange={setText} />
        {railOpen && hasSide && <SectionRail section={section} items={items} number={number} about={about} />}

        <ErrorText>{error}</ErrorText>
        {note && <p className="notice small">{note}</p>}

        {!written && (
          <SectionChecks section={section} recipe={recipe} allSections={allSections} text={text} setText={setText} unsaved={unsaved} unchanged={unchanged}
            lockedOut={lockedOut} fixes={fixes} setFixes={setFixes} proseFlags={openProse} ignoreProse={(f) => setIgnoredProse((all) => [...all, proseKey(section, f)])} setNote={setNote} onChanged={onChanged} draftText={draftText} number={number} />
        )}
        {written && section.contract_check && <ContractResults results={section.contract_check.results} />}
      </div>
    </div>
  );
}
