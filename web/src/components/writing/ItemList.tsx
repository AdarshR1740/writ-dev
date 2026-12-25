import { type ResearchItem } from "../../lib/types";
import { Loading } from "../ui";

export function ItemList({ items }: { items: ResearchItem[] | null }) {
  if (!items) return <Loading />;
  if (!items.length) return <p className="small muted">None.</p>;
  return (
    <ol className="item-list">
      {items.map((i) => (
        <li key={i.id} id={`ref-${i.id}`} tabIndex={-1}>
          <span className="small">{i.statement}</span>
          {i.sources?.url && <a className="small" href={i.sources.url} target="_blank" rel="noreferrer">{i.sources.title || "source"}</a>}
        </li>
      ))}
    </ol>
  );
}
