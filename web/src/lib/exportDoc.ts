// Export a finished piece from the browser: Word, a download, or the clipboard. The text itself comes from exportText.ts.
import { bodyHtml, escapeHtml, markdown, toBlocks, webUrl, type ExportPiece } from "./exportText";
import { parseInline, type Block, type Inline } from "./sectionMarkdown";

export { bodyHtml, documentHtml, fileName, inlineHtml, markdown, toBlocks, type ExportPiece } from "./exportText";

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
