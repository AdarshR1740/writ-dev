import type { ReactNode } from "react";
import { Link } from "react-router-dom";

/** Repo files that the notices link to, mapped to the pages that show them. */
const INTERNAL: Record<string, string> = { "PRIVACY.md": "/privacy", "TERMS.md": "/terms" };

const INLINE = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;

/** Bold and links inside one line. Only web, mail and known page addresses become links. */
function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const k = `${key}-${n++}`;
    if (m[1] !== undefined) {
      out.push(<strong key={k}>{m[1]}</strong>);
    } else if (INTERNAL[m[3]]) {
      out.push(<Link key={k} to={INTERNAL[m[3]]}>{m[2]}</Link>);
    } else if (/^(https?:|mailto:)/.test(m[3])) {
      out.push(<a key={k} href={m[3]} rel="noopener noreferrer">{m[2]}</a>);
    } else {
      out.push(m[2]); // an address we do not know: keep the words, drop the link
    }
    last = at + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
const isTableRule = (line: string) => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line);

/**
 * Renders the small markdown the legal notices use: # and ## headings, paragraphs, "- " lists,
 * pipe tables, **bold** and [links](…). Nothing else, and no raw HTML.
 */
export function MiniMarkdown({ source }: { source: string }) {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const key = `b${i}`;
    if (!line.trim()) { i++; continue; }
    const h = /^(#{1,2})\s+(.*)$/.exec(line);
    if (h) {
      blocks.push(h[1].length === 1 ? <h1 key={key}>{inline(h[2], key)}</h1> : <h2 key={key}>{inline(h[2], key)}</h2>);
      i++;
    } else if (/^\s*-\s+/.test(line)) {
      const items: ReactNode[] = [];
      while (i < lines.length && /^\s*-\s+/.test(lines[i])) {
        items.push(<li key={`${key}-${i}`}>{inline(lines[i].replace(/^\s*-\s+/, ""), `${key}-${i}`)}</li>);
        i++;
      }
      blocks.push(<ul key={key}>{items}</ul>);
    } else if (line.trim().startsWith("|") && i + 1 < lines.length && isTableRule(lines[i + 1])) {
      const head = cells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) rows.push(cells(lines[i++]));
      blocks.push(
        <div className="legal-table" key={key}>
          <table>
            <thead><tr>{head.map((c, j) => <th key={j} scope="col">{inline(c, `${key}-h${j}`)}</th>)}</tr></thead>
            <tbody>{rows.map((r, a) => <tr key={a}>{r.map((c, j) => <td key={j}>{inline(c, `${key}-${a}-${j}`)}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
    } else {
      const para: string[] = [];
      while (i < lines.length && lines[i].trim() && !/^(#{1,2}\s|\s*-\s)/.test(lines[i]) && !lines[i].trim().startsWith("|")) para.push(lines[i++].trim());
      blocks.push(<p key={key}>{inline(para.join(" "), key)}</p>);
    }
  }
  return <>{blocks}</>;
}
