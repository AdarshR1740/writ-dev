// GENERATED from web/src/lib/exportText.ts in the Writ app by scripts/export-text-rules.mjs. Do not edit here:
// change it in the app, then run the script again.

// A finished piece as Markdown and HTML. The exports of the web app (exportDoc.ts) and of the MCP server use these same rules: the
// server has a generated copy, so this file uses nothing of the browser and imports only sectionMarkdown.ts.
// After a change here or there, run `node mcp-server/scripts/export-text-rules.mjs` (a test compares the copies).
// Section text is the Markdown the editor writes; sectionMarkdown.ts reads it. Anything it doesn't know is kept as text.
import { blocksToMarkdown, parseBlocks, parseInline, type Block, type Inline } from "./section-markdown.js";

/** `level` 3 is a sub-heading under the main heading above it; anything else is a main heading. */
export interface ExportSection { heading: string; content: string; level?: number | null }
export interface ExportSource { title: string; url: string | null; published: string | null }
export interface ExportPiece {
  title: string;
  sections: ExportSection[];
  disclosure?: string | null;
  sources?: ExportSource[];
  metaTitle?: string | null;
  metaDescription?: string | null;
}

/** Sections as blocks. A single section headed like the piece doesn't repeat the title. */
export function toBlocks(piece: ExportPiece): Block[] {
  const single = piece.sections.length === 1 && piece.sections[0].heading.trim().toLowerCase() === piece.title.trim().toLowerCase();
  const out: Block[] = [];
  for (const s of piece.sections) {
    if (!single && s.heading.trim()) out.push({ kind: s.level === 3 ? "h3" : "h2", text: s.heading.trim() });
    out.push(...parseBlocks(s.content));
  }
  return out;
}

/** A source's address, when it is one a reader can safely open. */
export const webUrl = (url: string | null): string => (url && /^https?:\/\//i.test(url) ? url : "");
export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const TAG = { strong: "strong", em: "em", u: "u", s: "s" } as const;

/** Inline Markdown to HTML. Only http(s) links become links. */
export function inlineHtml(text: string): string {
  const html = (nodes: Inline[]): string => nodes.map((n) => {
    if (n.kind === "text") return escapeHtml(n.text.replace(/\n/g, " "));
    if (n.kind === "link") return `<a href="${escapeHtml(n.url)}">${html(n.children)}</a>`;
    return `<${TAG[n.kind]}>${html(n.children)}</${TAG[n.kind]}>`;
  }).join("");
  return html(parseInline(text));
}

// Numbered lists go 1, a, i by depth, then start again, like the editor.
const OL_TYPE = ["", ' type="a"', ' type="i"'];

/** `depth` counts the lists around this block. */
function blockHtml(b: Block, depth = 0): string {
  if (b.kind === "ul" || b.kind === "ol") {
    const attrs = b.kind === "ol" ? `${OL_TYPE[depth % 3]}${b.start !== undefined ? ` start="${b.start}"` : ""}` : "";
    const items = b.items.map((item) => `  <li>${item.map((x, i) => (i === 0 && x.kind === "p" ? inlineHtml(x.text) : `\n${blockHtml(x, depth + 1)}`)).join("")}</li>`);
    return `<${b.kind}${attrs}>\n${items.join("\n")}\n</${b.kind}>`;
  }
  if (b.kind === "quote") return `<blockquote>\n${b.blocks.map((x) => blockHtml(x, depth)).join("\n")}\n</blockquote>`;
  if (b.kind === "table") {
    const [head, ...body] = b.rows;
    return `<table>\n<thead><tr>${head.map((c) => `<th>${inlineHtml(c)}</th>`).join("")}</tr></thead>\n<tbody>\n${body.map((r) => `<tr>${r.map((c) => `<td>${inlineHtml(c)}</td>`).join("")}</tr>`).join("\n")}\n</tbody>\n</table>`;
  }
  return `<${b.kind}>${inlineHtml(b.text)}</${b.kind}>`;
}

/** The body as HTML, without the title: what a CMS editor or WordPress wants. */
export function bodyHtml(piece: ExportPiece): string {
  const parts = toBlocks(piece).map((b) => blockHtml(b));
  if (piece.sources?.length) {
    parts.push("<h2>Sources</h2>", `<ol>\n${piece.sources.map((s) => `  <li>${webUrl(s.url) ? `<a href="${escapeHtml(webUrl(s.url))}">${escapeHtml(s.title || webUrl(s.url))}</a>` : escapeHtml(s.title)}${s.published ? `, ${escapeHtml(s.published)}` : ""}</li>`).join("\n")}\n</ol>`);
  }
  if (piece.disclosure?.trim()) parts.push(`<p><em>${escapeHtml(piece.disclosure.trim())}</em></p>`);
  return parts.join("\n");
}

/** A complete HTML document, for download. */
export function documentHtml(piece: ExportPiece): string {
  const meta = piece.metaDescription ? `\n<meta name="description" content="${escapeHtml(piece.metaDescription)}">` : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(piece.metaTitle || piece.title)}</title>${meta}
</head>
<body>
<h1>${escapeHtml(piece.title)}</h1>
${bodyHtml(piece)}
</body>
</html>
`;
}

/** A source's title or date as plain Markdown text: a page's own title must not become a link or a tag. */
const plain = (s: string) => s.replace(/\s+/g, " ").replace(/[\\[\]<>]/g, "\\$&");

export function markdown(piece: ExportPiece): string {
  const blocks = [blocksToMarkdown(toBlocks(piece))].filter(Boolean);
  if (piece.sources?.length) blocks.push("## Sources", piece.sources.map((s, i) => `${i + 1}. ${webUrl(s.url) ? `[${plain(s.title || webUrl(s.url))}](${webUrl(s.url)})` : plain(s.title)}${s.published ? `, ${plain(s.published)}` : ""}`).join("\n"));
  if (piece.disclosure?.trim()) blocks.push(`*${piece.disclosure.trim()}*`);
  return `# ${piece.title}\n\n${blocks.join("\n\n")}\n`;
}

export function fileName(title: string, ext: string): string {
  return `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "piece"}.${ext}`;
}
