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
  // Compact unless the card is the one being reviewed (focused) or being edited.
  const expanded = focused || editing !== null;
  const src = item.sources;
  // Items from cards added earlier may still carry a quote that repeats the statement.
  const shownQuote = item.card_id ? cardDetail(item.statement, item.quote) : item.quote;
  const link =src?.url && item.quote
    ? `${src.url}#:~:text=${encodeURIComponent(item.quote.split(" … ")[0].slice(0, 120))}`
    : src?.url ?? null;
  return (
    <article id={`item-${item.id}`} className={`research ${item.status}${focused ? " focused" : ""}`} onClick={onFocus}>
      <div className="row" style={{ gap: 6 }}>
        <span className="tag">{publisherOf(item)}</span>
        {item.status !== "unreviewed" && <span className={`tag ${item.status === "approved" ? "ok" : ""}`}>{item.status}</span>}
        {item.edited && <span className="tag">edited</span>}
        <span className="spacer" />
        {!locked && editing === null && (
          <>
            <button type="button" className="btn btn-small" onClick={() => setEditing(item.statement)}>Edit</button>
            {item.status !== "rejected" && <button type="button" className="btn btn-small" onClick={() => onReview("rejected")}>Reject</button>}
            {item.status !== "approved" && <button type="button" className="btn btn-small btn-primary" onClick={() => onReview("approved")}>Approve</button>}
            {item.status !== "unreviewed" && <button type="button" className="btn btn-quiet btn-small" onClick={() => onReview("unreviewed")}>Undo</button>}
          </>
        )}
      </div>
      {editing === null ? (
        <p className={`claim${expanded ? "" : " clamp"}`}>{item.statement}</p>
      ) : (
        <div className="stack" style={{ gap: 8 }}>
          <CleanTextarea rows={3} value={editing} onChange={(e) => setEditing(e.target.value)} aria-label="Statement" autoFocus />
          <div className="row">
            <button type="button" className="btn btn-small btn-primary" onClick={() => { onReview("approved", editing); setEditing(null); }}>Save and approve</button>
            <button type="button" className="btn btn-quiet btn-small" onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </div>
      )}
      {expanded && shownQuote && <blockquote className="quote">{shownQuote}</blockquote>}
      {item.quote_status === "unverified" && (
        <p className="small flag-text">This quote wasn't found word for word in the source. Open the source and check before approving.</p>
      )}
      {expanded && <div className="meta">
        {item.card_id ? <span>From your insight cards</span> : link ? <a href={link} target="_blank" rel="noreferrer">{src?.title || src?.url}</a> : <span>{src?.title}</span>}
        {src?.published && <span>· {src.published}</span>}
        {item.secondary && <span className="tag flag">secondary: trace it to the original</span>}
        {item.quote_status === "verified" && <span className="tag ok" title="The model quoted it and we found it word for word in the source">quote checked</span>}
        {item.quote_status === "cited" && item.source_id && <span className="tag" title="The provider's citation API returned this passage">cited passage</span>}
        {src && !locked && (
          <button type="button" className="btn btn-quiet btn-small" onClick={(e) => { e.stopPropagation(); onLibrary(!src.in_library); }}>
            {src.in_library ? "In library ✓" : "Add source to library"}
          </button>
        )}
      </div>}
    </article>
  );
}
