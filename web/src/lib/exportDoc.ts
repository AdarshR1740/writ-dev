// Export a finished piece: Markdown, HTML (file, clipboard, WordPress) and Word.
// Section text is the Markdown the editor writes; sectionMarkdown.ts reads it. Anything it doesn't know is kept as text.
import { blocksToMarkdown, parseBlocks, parseInline, type Block, type Inline } from "./sectionMarkdown";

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
const webUrl = (url: string | null): string => (url && /^https?:\/\//i.test(url) ? url : "");
const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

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

export function markdown(piece: ExportPiece): string {
  const blocks = [blocksToMarkdown(toBlocks(piece))].filter(Boolean);
  if (piece.sources?.length) blocks.push("## Sources", piece.sources.map((s, i) => `${i + 1}. ${s.url ? `[${s.title || s.url}](${s.url})` : s.title}${s.published ? `, ${s.published}` : ""}`).join("\n"));
  if (piece.disclosure?.trim()) blocks.push(`*${piece.disclosure.trim()}*`);
  return `# ${piece.title}\n\n${blocks.join("\n\n")}\n`;
}

/** A Word document (opens in Word, Google Docs and Pages). Loaded only when asked for. */
export async function docxBlob(piece: ExportPiece): Promise<Blob> {
  const { AlignmentType, BorderStyle, Document, ExternalHyperlink, HeadingLevel, LevelFormat, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } = await import("docx");
  type Run = InstanceType<typeof TextRun | typeof ExternalHyperlink>;
  type Marks = { bold?: boolean; italics?: boolean; underline?: object; strike?: boolean; style?: string };
  const MARK = { strong: { bold: true }, em: { italics: true }, u: { underline: {} }, s: { strike: true } } as const;
  const inlineRuns = (nodes: Inline[], marks: Marks): Run[] => nodes.flatMap((n): Run[] => {
    if (n.kind === "text") return [new TextRun({ ...marks, text: n.text.replace(/\n/g, " ") })];
    if (n.kind === "link") return [new ExternalHyperlink({ link: n.url, children: inlineRuns(n.children, { ...marks, style: "Hyperlink" }) })];
    return inlineRuns(n.children, { ...marks, ...MARK[n.kind] });
  });
  const runs = (text: string, marks: Marks = {}) => inlineRuns(parseInline(text), marks);

  type Child = InstanceType<typeof Paragraph> | InstanceType<typeof Table>;
  const HEADINGS = { h2: HeadingLevel.HEADING_1, h3: HeadingLevel.HEADING_2, h4: HeadingLevel.HEADING_3, h5: HeadingLevel.HEADING_4 };
  const NUMBERS = [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN];
  const STEP = 720; // half an inch per list level or quote
  // Each numbered list has its own numbering, so it counts from its own start and not on from the list before it.
  const numbering: { reference: string; levels: object[] }[] = [];
  const numberList = (start: number): string => {
    const reference = `list-${numbering.length + 1}`;
    numbering.push({
      reference,
      levels: Array.from({ length: 9 }, (_, level) => ({
        level, start, format: NUMBERS[level % 3], text: `%${level + 1}.`, alignment: AlignmentType.LEFT,
        style: { paragraph: { indent: { left: STEP * (level + 1), hanging: 360 } } },
      })),
    });
    return reference;
  };
  /** `depth` counts the lists around the block; a quote adds an indent and a line down its left side. */
  const docx = (b: Block, depth = 0, quoted = false): Child[] => {
    const border = quoted ? { border: { left: { style: BorderStyle.SINGLE, size: 12, space: 12, color: "BFBFBF" } } } : {};
    const left = STEP * (depth + (quoted ? 1 : 0));
    const indent = left ? { indent: { left } } : {};
    if (b.kind === "ul" || b.kind === "ol") {
      const level = Math.min(depth, 8);
      const mark = b.kind === "ul" ? { bullet: { level } } : { numbering: { reference: numberList(b.start ?? 1), level } };
      return b.items.flatMap((item) => item.flatMap((x, i) => (i === 0 && x.kind === "p"
        ? [new Paragraph({ children: runs(x.text), ...mark, ...border })]
        : docx(x, depth + 1, quoted))));
    }
    if (b.kind === "quote") return b.blocks.flatMap((x) => docx(x, depth, true));
    if (b.kind === "table") {
      return [new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: b.rows.map((r, ri) => new TableRow({
          tableHeader: ri === 0,
          children: r.map((c) => new TableCell({ children: [new Paragraph({ children: runs(c, ri === 0 ? { bold: true } : {}) })] })),
        })),
      })];
    }
    if (b.kind === "p") return [new Paragraph({ children: runs(b.text), ...indent, ...border })];
    return [new Paragraph({ children: runs(b.text), heading: HEADINGS[b.kind], ...indent, ...border })];
  };
  const children: Child[] = [new Paragraph({ text: piece.title, heading: HeadingLevel.TITLE }), ...toBlocks(piece).flatMap((b) => docx(b))];
  if (piece.sources?.length) {
    children.push(new Paragraph({ text: "Sources", heading: HeadingLevel.HEADING_1 }));
    piece.sources.forEach((s, i) => children.push(new Paragraph({
      children: [
        new TextRun(`${i + 1}. `),
        webUrl(s.url) ? new ExternalHyperlink({ link: webUrl(s.url), children: [new TextRun({ text: s.title || webUrl(s.url), style: "Hyperlink" })] }) : new TextRun(s.title),
        ...(s.published ? [new TextRun(`, ${s.published}`)] : []),
      ],
    })));
  }
  if (piece.disclosure?.trim()) children.push(new Paragraph({ children: [new TextRun({ text: piece.disclosure.trim(), italics: true })] }));
  const doc = new Document({ creator: "Writ", title: piece.title, description: piece.metaDescription ?? undefined, numbering: { config: numbering as never }, sections: [{ children }] });
  return Packer.toBlob(doc);
}

export function fileName(title: string, ext: string): string {
  return `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "piece"}.${ext}`;
}

export function download(blob: Blob, name: string): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Copy as formatted text, so headings and links survive a paste into Google Docs, WordPress or Webflow. */
export async function copyFormatted(piece: ExportPiece): Promise<void> {
  const html = `<h1>${escapeHtml(piece.title)}</h1>\n${bodyHtml(piece)}`;
  if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
    await navigator.clipboard.write([new ClipboardItem({
      "text/html": new Blob([html], { type: "text/html" }),
      "text/plain": new Blob([markdown(piece)], { type: "text/plain" }),
    })]);
  } else {
    await navigator.clipboard.writeText(markdown(piece));
  }
}
