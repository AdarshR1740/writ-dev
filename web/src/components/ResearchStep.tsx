import { researchLocked } from "../lib/stepViews";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { callFunction, errorMessage, supabase } from "../lib/supabase";
import { must, useLoad } from "../lib/useLoad";
import { formatCost, plural } from "../lib/format";
import { SOURCE_TYPE_LABELS, type Card, type Piece, type Section, type ResearchItem, type Source } from "../lib/types";
import { AiAction, ClearButton, ErrorText, Loading } from "./ui";
import { normalise } from "../lib/recipes";
import { cardDetail } from "../lib/cards";
import { useShowCosts } from "../lib/showCosts";
import { useEditLock, withShortLock } from "../lib/locks";
import { LockBanner } from "./LockBanner";
import { AddSource } from "./research/AddSource";
import { ItemView } from "./research/ItemView";
import { words } from "../lib/researchItems";

interface Loaded {
  items: ResearchItem[];
  pieceItems: ResearchItem[];
  library: Source[];
  cards: Card[];
}

/** Research and its review gate, for the whole piece or one section. */
export function ResearchStep({ piece, section, blocked, onAdvanced }: {
  piece: Piece;
  section?: Section;
  blocked?: string | null;
  onAdvanced: () => void;
}) {
  const { data, error, reload, setData } = useLoad<Loaded>(async () => {
    const itemQuery = supabase.from("research_items").select("*, sources(id, url, title, published, in_library)")
      .eq("piece_id", piece.id);
    const [items, pieceItems, library, cards] = await Promise.all([
      (section ? itemQuery.eq("scope", "section").eq("section_key", section.id) : itemQuery.eq("scope", "piece"))
        .order("created_at").then(must<ResearchItem[]>),
      section
        ? supabase.from("research_items").select("*, sources(id, url, title, published, in_library)")
          .eq("piece_id", piece.id).eq("scope", "piece").eq("status", "approved").then(must<ResearchItem[]>)
        : Promise.resolve([] as ResearchItem[]),
      supabase.from("sources").select("id, url, title, published, origin, in_library, tags, last_checked")
        .eq("company_id", piece.company_id).eq("in_library", true).then(must<Source[]>),
      supabase.from("cards").select("*").eq("company_id", piece.company_id).then(must<Card[]>),
    ]);
    return { items, pieceItems, library, cards };
  }, [piece.id, section?.id]);

  // The open card, by id, because the list re-sorts as items are decided. Null opens the first one, or none once locked.
  const [focusId, setFocusId] = useState<string | null>(null);
  // The card the writer moved to, until the keyboard focus has followed.
  const moveTo = useRef<string | null>(null);
  const [allInsights, setAllInsights] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const showCosts = useShowCosts();
  const [note, setNote] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = section ? section.status !== "research" : researchLocked(piece.stage);
  const recipe = normalise(piece.recipe);
  const reviewing = recipe.research.review;
  const canSearch = recipe.research.web_search && (section ? recipe.sections.research : recipe.research.enabled);
  const scopePayload: Record<string, string> = section ? { section_id: section.id } : { piece_id: piece.id };
  // One person (or one Claude) at a time works on a piece's research. The lock is taken on the first change.
  const lock = useEditLock(piece.id, "research", null, !locked);
  const researchBusyMessage = "Someone else is working on the research. Take over from the banner to continue.";

  const ordered = useMemo(() => {
    const rank = { unreviewed: 0, approved: 1, rejected: 2 } as const;
    return [...(data?.items ?? [])].sort((a, b) => rank[a.status] - rank[b.status]);
  }, [data?.items]);
  const focus = Math.max(locked ? -1 : 0, ordered.findIndex((i) => i.id === focusId));
  const openCard = useCallback((id: string | undefined) => {
    if (!id) return;
    moveTo.current = id;
    setFocusId(id);
  }, []);
  /** After new items arrive: leave an unreviewed card open, otherwise open the first item to review. */
  const openNew = () => setFocusId((id) => (ordered.some((i) => i.id === id && i.status === "unreviewed") ? id : null));

  const review = useCallback(async (item: ResearchItem, decision: ResearchItem["status"], statement?: string) => {
    setActionError(null);
    if (!(await lock.ensure())) { setActionError(researchBusyMessage); return; }
    // Once an item is decided, the next one to review opens by itself; after the last, back to any that were skipped.
    const at = ordered.findIndex((i) => i.id === item.id);
    const waiting = (i: ResearchItem) => i.status === "unreviewed" && i.id !== item.id;
    const next = decision === "unreviewed" ? item : ordered.slice(at + 1).find(waiting) ?? ordered.find(waiting) ?? item;
    openCard(next.id);
    // Optimistic: reviewing is the fast path, so don't wait for the round trip.
    setData((d) => d && { ...d, items: d.items.map((i) => (i.id === item.id ? { ...i, status: decision, statement: statement ?? i.statement } : i)) });
    const { error: err } = await supabase.rpc("review_item", { item: item.id, decision, new_statement: statement ?? null });
    if (err) {
      setActionError(err.message);
      openCard(item.id);
      reload();
    }
  }, [setData, reload, lock.ensure, ordered, openCard]);

  // Keyboard review: j/k to move, a to approve, r to reject, u to undo.
  // A layout effect, like the one below: a key must act on the card that is open on screen, never on the one before it.
  useLayoutEffect(() => {
    if (locked || !reviewing) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable]") || e.metaKey || e.ctrlKey || e.altKey) return;
      const item = ordered[focus];
      // At either end there is no card to move to.
      if (e.key === "j") openCard(ordered[focus + 1]?.id);
      else if (e.key === "k") openCard(ordered[focus - 1]?.id);
      else if (item && e.key === "a") review(item, "approved");
      else if (item && e.key === "r") review(item, "rejected");
      else if (item && e.key === "u") review(item, "unreviewed");
      else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [ordered, focus, review, openCard, locked, reviewing]);

  // The scroll and the keyboard focus move in the same step that opens the card, not a moment later.
  useLayoutEffect(() => {
    const card = document.getElementById(`item-${ordered[focus]?.id}`);
    card?.scrollIntoView({ block: "nearest" });
    // Never take the cursor from a text box, in this card or anywhere else, or from a button in this card.
    const typing = document.activeElement?.closest("input, textarea, select, [contenteditable]");
    if (moveTo.current !== ordered[focus]?.id) return;
    moveTo.current = null;
    if (!typing && !card?.contains(document.activeElement)) card?.focus({ preventScroll: true });
  }, [focus, ordered]);

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!data) return <Loading />;

  const counts = {
    unreviewed: data.items.filter((i) => i.status === "unreviewed").length,
    approved: data.items.filter((i) => i.status === "approved").length,
    rejected: data.items.filter((i) => i.status === "rejected").length,
  };
  const usedStatements = new Set(data.items.map((i) => i.statement));
  const unusedPieceItems = data.pieceItems.filter((i) => !usedStatements.has(i.statement));
  const pieceWords = words(`${piece.title} ${piece.primary_keyword} ${piece.topic} ${section?.heading ?? ""}`);
  const usedSources = new Set(data.items.map((i) => i.source_id));
  const usedCards = new Set(data.items.map((i) => i.card_id));
  const librarySuggestions = data.library
    .filter((s) => !usedSources.has(s.id))
    .map((s) => ({ s, score: [...words(`${s.title} ${s.tags.join(" ")}`)].filter((w) => pieceWords.has(w)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  const cardSuggestions = data.cards
    .filter((c) => !usedCards.has(c.id))
    .map((c) => ({ c, score: [...words(`${c.claim} ${c.tags.join(" ")}`)].filter((w) => pieceWords.has(w)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);

  const onSearchDone = (r: { added: number; unverified?: number; cost_usd: number | null }) => {
    setNote(`${plural(r.added, "new item")} to review.${r.unverified ? ` ${r.unverified} quote${r.unverified === 1 ? "" : "s"} couldn't be found on the page; check those first.` : ""} ${showCosts && r.cost_usd !== null ? `This search cost ${formatCost(r.cost_usd)}.` : ""}`.trim());
    openNew();
    reload();
  };

  // `refresh: false` for actions that move to another step, where this step's own data is about to go away.
  async function act(fn: () => Promise<void>, refresh = true) {
    setBusy(true);
    setActionError(null);
    try {
      if (!(await lock.ensure())) throw new Error(researchBusyMessage);
      await fn();
      if (refresh) await reload();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const addCard = (c: Card) => act(async () => {
    must(await supabase.from("research_items").insert({
      company_id: piece.company_id,
      piece_id: piece.id,
      scope: section ? "section" : "piece",
      section_key: section?.id ?? null,
      card_id: c.id,
      statement: c.claim,
      quote: cardDetail(c.claim, c.detail),
      source_type: "card",
    }).select("id"));
  });

  return (
    <div className={`workbench research-bench${locked ? " no-rail" : ""}`}>
      <div className="stack-lg">
        {lock.other && (
          <LockBanner holder={lock.other} what="the research" problem={lock.problem} onTakeOver={() => void lock.takeOver()} />
        )}
        <div className="gate review-bar">
          <div className="stack" style={{ gap: 4 }}>
            <strong>
              {data.items.length === 0
                ? "No research yet"
                : !reviewing
                ? `${plural(counts.approved, "item")}, approved automatically`
                : counts.unreviewed > 0
                ? <><span className="count-chip">{counts.unreviewed} / {data.items.length}</span> items to review</>
                : `${counts.approved} approved, ${counts.rejected} rejected`}
            </strong>
          </div>
          <span className="spacer" />
          {!locked && (
            <ClearButton what={section ? "this section's research" : "the research"} label="Clear research"
              consequence={`Every research item${section ? " for this section" : ""} is removed, approved or not. Your library of saved sources stays.`}
              disabledReason={busy ? "Wait for the current action to finish" : data.items.length === 0 ? "There is no research to clear" : null}
              onConfirm={async () => {
                if (!(await lock.ensure())) throw new Error(researchBusyMessage);
                const { error: err } = await supabase.rpc("clear_research", { target_piece: piece.id, target_section: section?.id ?? null });
                if (err) {
                  // The research may have been finished (here or elsewhere) while the dialog was open.
                  if (/finished; reopen it first/.test(err.message)) {
                    throw new Error(`${section ? "This section's research" : "The research"} was finished while this window was open, so it can't be cleared now. Close this window, press Reopen research, then clear it.`);
                  }
                  throw err;
                }
                setNote(null);
                await reload();
              }} />
          )}
          {!locked && canSearch && (
            <AiAction<{ added: number; unverified?: number; cost_usd: number | null }>
              fn="research"
              label={data.items.length ? "Search again" : "Do automated research"}
              primary={data.items.length === 0}
              disabled={Boolean(blocked)}
              reason="Not yet: see the note in this step"
              payload={{ action: "search", ...scopePayload }}
              onDone={onSearchDone}
            />
          )}
          {!locked && (
            <button type="button" className={`btn${counts.approved > 0 || !canSearch ? " btn-primary" : ""}`} disabled={busy || (reviewing && counts.unreviewed > 0)}
              onClick={() => act(async () => {
                const { error: err } = section
                  ? await supabase.rpc("complete_section_research", { target_section: section.id })
                  : await supabase.rpc("complete_piece_research", { target_piece: piece.id });
                if (err) throw err;
                onAdvanced();
              }, false)}>
              {counts.approved === 0 ? <>Continue without research <span aria-hidden="true">→</span></> : "Finish research"}
            </button>
          )}
          {locked && <span className="tag ok">Locked</span>}
          {locked && (section ? section.status === "brief" : piece.stage !== "contract" && piece.stage !== "done") && (
            <button type="button" className="btn btn-small" disabled={busy} onClick={() => {
              void act(async () => {
                const { error: err } = section
                  ? await supabase.rpc("reopen_section_research", { target_section: section.id })
                  // Reopening the piece's research also unconfirms the outline, which is outline work.
                  : await withShortLock(piece.id, "outline", async () => await supabase.rpc("reopen_piece_research", { target_piece: piece.id }));
                if (err) throw err;
                onAdvanced();
              }, false);
            }}>Reopen research</button>
          )}
        </div>

        <ErrorText>{actionError}</ErrorText>
        {note && <p className="notice">{note}</p>}

        <div className="card-list">
          {ordered.map((item, i) => (
            <ItemView
              key={item.id}
              item={item}
              focused={i === focus}
              locked={locked}
              onFocus={() => { if (i !== focus) openCard(item.id); }}
              onReview={(d, s) => review(item, d, s)}
              onLibrary={(inLibrary) => item.source_id && act(async () => {
                const r = await callFunction<{ in_library: boolean; saved_text?: boolean }>("research", {
                  action: "library", source_id: item.source_id, in_library: inLibrary,
                });
                if (r.in_library && r.saved_text === false) {
                  setNote("Added to the library, but the page couldn't be saved. When you use it later, you'll be asked to paste its text.");
                }
              })}
            />
          ))}
        </div>
      </div>

      {!locked && (
        <aside className="rail" aria-label="Find research">
          {blocked && <p className="notice info">{blocked}</p>}
          {section && recipe.sections.reuse_piece_items && unusedPieceItems.length > 0 && (
            <details className="side-group" open>
              <summary>From piece research <span className="muted">· {unusedPieceItems.length}</span></summary>
              <div className="stack" style={{ gap: 8 }}>
              <p className="small muted">Already approved for the piece. Reuse what this section needs.</p>
              {unusedPieceItems.slice(0, 8).map((i) => (
                <div key={i.id} className="insight-item">
                  <span className="small">{i.statement}</span>
                  <div className="row"><span className="tag">{SOURCE_TYPE_LABELS[i.source_type]}</span><span className="spacer" />
                    <button type="button" className="btn btn-small" disabled={busy} onClick={() => act(async () => {
                      const { error: err } = await supabase.rpc("use_piece_item", { item: i.id, target_section: section.id });
                      if (err) throw err;
                    })}>Use</button></div>
                </div>
              ))}
              </div>
            </details>
          )}
          {recipe.research.manual && (
            <details className="side-group" open={addOpen} onToggle={(e) => setAddOpen(e.currentTarget.open)}>
              <summary>Add your own sources</summary>
              <AddSource piece={piece} scope={scopePayload} onAdded={(n) => { setAddOpen(false); setNote(`${plural(n, "new item")} from your source.`); openNew(); reload(); }} />
            </details>
          )}

          {recipe.research.cards && cardSuggestions.length > 0 && (
            <details className="side-group" open>
              <summary>Your insights <span className="muted">· {cardSuggestions.length}</span></summary>
              <div className="stack" style={{ gap: 8 }}>
              {(allInsights ? cardSuggestions : cardSuggestions.slice(0, 3)).map(({ c }) => (
                <div key={c.id} className="insight-item">
                  <span className="small">{c.claim}</span>
                  <div className="row"><span className="faint">{[c.citation === "internal" ? "Internal" : "Public", c.source_where || c.source_who, c.source_date].filter(Boolean).join(" · ")}</span>
                    <button type="button" className="btn btn-small" disabled={busy} onClick={() => addCard(c)}>Add</button></div>
                </div>
              ))}
              <div className="row">
                {cardSuggestions.length > 3 && (
                  <button type="button" className="link-button" onClick={() => setAllInsights((v) => !v)}>
                    {allInsights ? "Show fewer" : `Show ${cardSuggestions.length - 3} more`}
                  </button>
                )}
                <span className="spacer" />
                <Link to="/insights" className="btn btn-small">+ Add insight</Link>
              </div>
              </div>
            </details>
          )}

          {recipe.research.library && librarySuggestions.length > 0 && (
            <details className="side-group">
              <summary>From your library <span className="muted">· {librarySuggestions.length}</span></summary>
              <div className="stack" style={{ gap: 8 }}>
              {librarySuggestions.map(({ s }) => (
                <div key={s.id} className="insight-item">
                  <strong className="small">{s.title}</strong>
                  <AiAction<{ added: number }>
                    fn="research"
                    primary={false}
                    label="Use"
                    payload={{ action: "extract_source", ...scopePayload, source_id: s.id }}
                    onDone={(r) => { setNote(`${plural(r.added, "new item")} from your library.`); openNew(); reload(); }}
                  />
                </div>
              ))}
              </div>
            </details>
          )}
        </aside>
      )}
    </div>
  );
}
