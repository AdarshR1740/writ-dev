import { useState } from "react";
import { type ResearchItem } from "../../lib/types";
import { CleanTextarea } from "../ui";
import { cardDetail } from "../../lib/cards";
import { publisherOf } from "../../lib/researchItems";

export function ItemView({ item, focused, locked, onFocus, onReview, onLibrary }: {
  item: ResearchItem;
  focused: boolean;
  locked: boolean;
  onFocus: () => void;
  onReview: (d: ResearchItem["status"], statement?: string) => void;
  onLibrary: (inLibrary: boolean) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  // Compact unless the card is the open one (focused) or being edited. A locked card opens too, to read it.
  const expanded = focused || editing !== null;
  const src = item.sources;
  // Items from cards added earlier may still carry a quote that repeats the statement.
  const shownQuote = item.card_id ? cardDetail(item.statement, item.quote) : item.quote;
  // A card's detail is our own note, not someone's words, so it gets no quote marks.
  const quoteText = shownQuote && !item.card_id && !/^["“]/.test(shownQuote.trim()) ? `“${shownQuote.trim()}”` : shownQuote;
  const quoteChecked = item.quote_status === "verified"
    && <span className="tag ok" title="The model quoted it and we found it word for word in the source">✓ Quote checked</span>;
  const quoteAdvice = item.status === "approved" ? " Check the source before you use it."
    : locked ? "" : " Open the source and check before approving.";
  const link = src?.url && item.quote
    ? `${src.url}#:~:text=${encodeURIComponent(item.quote.split(" … ")[0].slice(0, 120))}`
    : src?.url ?? null;
  return (
    <article id={`item-${item.id}`} className={`research ${item.status}${focused ? " focused" : ""}${expanded ? " expanded" : ""}`}
      tabIndex={-1} aria-current={focused || undefined} onClick={onFocus}>
      <div className="row" style={{ gap: 6 }}>
        <span className="tag">{publisherOf(item)}</span>
        {item.status !== "unreviewed" && <span className={`tag ${item.status === "approved" ? "ok" : ""}`}>{item.status}</span>}
        {item.edited && <span className="tag">edited</span>}
        {!expanded && quoteChecked}
        <span className="spacer" />
        {!locked && expanded && editing === null && (
          <>
            <button type="button" className="btn btn-small" onClick={() => setEditing(item.statement)}>Edit</button>
            {item.status !== "rejected" && <button type="button" className="btn btn-small" onClick={() => onReview("rejected")}>Reject</button>}
            {item.status !== "approved" && <button type="button" className="btn btn-small btn-primary" onClick={() => onReview("approved")}>Approve</button>}
            {item.status !== "unreviewed" && <button type="button" className="btn btn-quiet btn-small" onClick={() => onReview("unreviewed")}>Undo</button>}
          </>
        )}
      </div>
      {editing === null ? (
        expanded
          ? <p className="claim">{item.statement}</p>
          // The click reaches the card, which opens it.
          : <button type="button" className="claim claim-open"><span className="claim clamp">{item.statement}</span></button>
      ) : (
        <div className="stack" style={{ gap: 8 }}>
          <CleanTextarea rows={3} value={editing} onChange={(e) => setEditing(e.target.value)} aria-label="Statement" autoFocus />
          <div className="row">
            <button type="button" className="btn btn-small btn-primary" onClick={() => { onReview("approved", editing); setEditing(null); }}>Save and approve</button>
            <button type="button" className="btn btn-quiet btn-small" onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </div>
      )}
      {expanded && quoteText && <blockquote className="quote">{quoteText}</blockquote>}
      {item.quote_status === "unverified" && (
        <p className="small flag-text">This quote wasn't found word for word in the source.{quoteAdvice}</p>
      )}
      {expanded && <div className="meta">
        {item.card_id ? <span>From your insight cards</span> : link ? <a href={link} target="_blank" rel="noreferrer">{src?.title || src?.url}</a> : <span>{src?.title}</span>}
        {src?.published && <span>· {src.published}</span>}
        {item.secondary && <span className="tag flag">secondary: trace it to the original</span>}
        {quoteChecked}
        {item.quote_status === "cited" && item.source_id && <span className="tag" title="The provider's citation API returned this passage">cited passage</span>}
        {src && !locked && (
          <button type="button" className="btn btn-small" style={{ marginLeft: "auto" }} onClick={(e) => { e.stopPropagation(); onLibrary(!src.in_library); }}>
            {src.in_library ? "In library ✓" : "+ Add to library"}
          </button>
        )}
      </div>}
    </article>
  );
}
