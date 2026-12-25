import { Fragment, type ReactNode } from "react";
import type { ResearchItem } from "../lib/types";
import { parseBlocks, parseInline, URL_PART, type Block, type Inline } from "../lib/sectionMarkdown";

/** A markdown link in the text, [label](https://…), with where it sits so one occurrence can be changed. */
export interface TextLink {
  label: string;
  url: string;
  start: number;
  end: number;
}

const LINK = new RegExp(String.raw`\[([^\]\n]+)\]\((${URL_PART})\)`, "g");

/** Every markdown link in the text, in order. */
export function findLinks(text: string): TextLink[] {
  return [...text.matchAll(LINK)].map((m) => ({ label: m[1], url: m[2], start: m.index ?? 0, end: (m.index ?? 0) + m[0].length }));
}

/** The text with one link turned back into plain words. */
export function unlink(text: string, link: TextLink): string {
  return `${text.slice(0, link.start)}${link.label}${text.slice(link.end)}`;
}

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url; // not a web address: show it as it was written
  }
};

const same = (a: string, b: string) => a.replace(/\/$/, "") === b.replace(/\/$/, "");

/** Inline Markdown as React nodes. Only http(s) links become links; nothing is injected as HTML. */
function renderInline(nodes: Inline[]): ReactNode[] {
  return nodes.map((n, i) => {
    if (n.kind === "text") return n.text;
    if (n.kind === "link") return <a key={i} href={n.url} target="_blank" rel="noreferrer" title={n.url}>{renderInline(n.children)}</a>;
    const Tag = n.kind;
    return <Tag key={i}>{renderInline(n.children)}</Tag>;
  });
}
const inline = (text: string) => renderInline(parseInline(text));

function renderBlock(b: Block, key: number): ReactNode {
  if (b.kind === "ul" || b.kind === "ol") {
    // The item's own text stays bare, as in a tight list; a second paragraph or a list under it is its own block.
    const items = b.items.map((item, i) => <li key={i}>{item.map((x, j) => (j === 0 && x.kind === "p" ? <Fragment key={j}>{inline(x.text)}</Fragment> : renderBlock(x, j)))}</li>);
    return b.kind === "ol" ? <ol key={key} start={b.start}>{items}</ol> : <ul key={key}>{items}</ul>;
  }
  if (b.kind === "quote") return <blockquote key={key}>{b.blocks.map(renderBlock)}</blockquote>;
  if (b.kind === "table") {
    const [header, ...rows] = b.rows;
    return (
      <table key={key}>
        <thead><tr>{header.map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead>
        <tbody>{rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{inline(c)}</td>)}</tr>)}</tbody>
      </table>
    );
  }
  const Tag = b.kind;
  return <Tag key={key}>{inline(b.text)}</Tag>;
}

/**
 * A section's Markdown, shown as a document: headings, lists, quotes, tables, text formatting and links (which open in a new
 * tab). Used where text is only read: the complete draft and the sign-off view.
 */
export function MarkdownView({ text }: { text: string }) {
  return <div className="linked-text">{parseBlocks(text).map(renderBlock)}</div>;
}

/** The text with its links as real, clickable links (opening in a new tab), paragraph by paragraph. */
export function LinkedText({ text }: { text: string }) {
  const paragraphs = text.split(/\n{2,}/);
  return (
    <div className="linked-text">
      {paragraphs.map((p, i) => {
        const nodes: ReactNode[] = [];
        let last = 0;
        for (const l of findLinks(p)) {
          if (l.start > last) nodes.push(p.slice(last, l.start));
          nodes.push(<a key={l.start} href={l.url} target="_blank" rel="noreferrer" title={l.url}>{l.label}</a>);
          last = l.end;
        }
        if (last < p.length) nodes.push(p.slice(last));
        return <p key={i}>{nodes}</p>;
      })}
    </div>
  );
}

/**
 * Every link in a section's text, one by one: where it goes, and what the section's research says about that source, so
 * the writer can open it, check it, and decide whether to keep the link. A link to a page that isn't in the research is
 * marked, since it is not something the AI was given.
 */
export function SourceLinks({ text, items, disabled, onChange }: {
  text: string;
  items: ResearchItem[] | null;
  disabled: boolean;
  onChange: (text: string) => void;
}) {
  const links = findLinks(text);
  if (links.length === 0) return null;
  const itemOf = (l: TextLink) => (items ?? []).find((i) => i.sources?.url && same(i.sources.url, l.url));
  // Until the research has loaded, nothing can be said about a link.
  const unknown = items ? links.filter((l) => !itemOf(l)).length : 0;
  return (
    <details className="fold-card source-links">
      <summary>Sources linked in this section ({links.length}){unknown > 0 && <span className="tag flag">{unknown} not in the research</span>}</summary>
      <p className="small muted">Open each one to check it. Remove any link you don't want to keep; the words stay.</p>
      <ul>
        {links.map((l) => {
          const item = itemOf(l);
          return (
            <li key={l.start}>
              <div className="stack" style={{ gap: 2, minWidth: 0 }}>
                <span><strong>{l.label}</strong> <span className="faint small">· {host(l.url)}</span></span>
                {item
                  ? <span className="small muted">{item.statement}</span>
                  : items && <span className="small" style={{ color: "var(--flag)" }}>Not in this section's research. Check this link before you keep it.</span>}
              </div>
              <span className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
                <a className="btn btn-small" href={l.url} target="_blank" rel="noreferrer">Open</a>
                {!disabled && <button type="button" className="btn btn-quiet btn-small" onClick={() => onChange(unlink(text, l))}>Remove link</button>}
              </span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
