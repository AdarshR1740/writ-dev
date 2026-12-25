// GENERATED from web/src/lib/sectionMarkdown.ts in the Writ app by scripts/export-text-rules.mjs. Do not edit here:
// change it in the app, then run the script again.

// Reads a section's Markdown: what the editor writes (see richExtensions.ts) and what the AI drafts. The read-only views
// (Links.tsx) and the exports (exportDoc.ts) both use this one reader, so they show the same thing.

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "strong" | "em" | "u" | "s"; children: Inline[] }
  | { kind: "link"; url: string; children: Inline[] };

export type Block =
  | { kind: "h2" | "h3" | "h4" | "h5" | "p"; text: string }
  /** Each item is its own blocks: normally one paragraph, then any list nested under it. `start` is set when it isn't 1. */
  | { kind: "ul"; items: Block[][] }
  | { kind: "ol"; items: Block[][]; start?: number }
  | { kind: "quote"; blocks: Block[] }
  | { kind: "table"; rows: string[][] };

// ---------- Inline ----------

// A link address may hold one level of brackets, as in https://en.wikipedia.org/wiki/Foo_(bar). Only http(s) links count.
export const URL_PART = String.raw`https?:\/\/(?:[^()\s]|\([^()\s]*\))+`;
// One character of marked-up text: a backslash escape (the editor writes snake\_case and 2\*3) or anything else.
const CH = String.raw`\\[\s\S]|[^\\]`;
const NO_STAR = String.raw`\\[\s\S]|[^\\*]`;
const HTML_KIND = { em: "em", strong: "strong", s: "s", u: "u" } as const;
const INLINE = new RegExp([
  String.raw`\\(?<escaped>[!-/:-@[-\x60{-~])`,
  String.raw`&(?<entity>lt|gt|amp|quot|nbsp|#39);`, // the editor writes < and & as entities
  String.raw`\[(?<label>(?:\\.|[^[\]\\\n])+)\]\((?<url>${URL_PART})\)`,
  // Bold and italic that start together: one ends first, or both end together.
  String.raw`\*\*\*(?=[^\s*])(?<emFirst>(?:${NO_STAR})+)\*(?!\*)(?<thenStrong>(?:${CH})+?)\*\*(?!\*)`,
  String.raw`\*\*\*(?=[^\s*])(?<strongFirst>(?:${NO_STAR})+)\*\*(?!\*)(?<thenEm>(?:${NO_STAR})+)\*(?!\*)`,
  String.raw`\*\*\*(?=[^\s*])(?<both>(?:${CH})+?)\*\*\*(?!\*)`,
  String.raw`\*\*(?=[^\s*])(?<strong>(?:${CH})+?)\*\*(?!\*)`,
  String.raw`\*(?=[^\s*])(?<em>(?:\*\*[^*]+\*\*|${NO_STAR})+?)\*(?!\*)`,
  String.raw`~~(?=[^\s~])(?<s>(?:${CH})+?)~~`,
  // Underline has no Markdown mark. The editor also writes the others as tags where the marks would be ambiguous.
  String.raw`<(?<tag>u|em|strong|s)>(?<tagged>(?:(?!<\/?\k<tag>>)(?:${CH}))+)<\/\k<tag>>`,
].join("|"), "g");
const ENTITY: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', nbsp: "\u00a0", "#39": "'" };

/** The inline marks of one paragraph, heading or cell. Anything that isn't a known mark stays as plain text. */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  const plain = (t: string) => {
    const last = out[out.length - 1];
    if (last?.kind === "text") last.text += t;
    else if (t) out.push({ kind: "text", text: t });
  };
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    plain(text.slice(at, m.index));
    at = m.index + m[0].length;
    const g = m.groups!;
    if (g.escaped) plain(g.escaped);
    else if (g.entity) plain(ENTITY[g.entity]);
    else if (g.url) out.push({ kind: "link", url: g.url, children: parseInline(g.label) });
    else if (g.emFirst) out.push({ kind: "strong", children: [{ kind: "em", children: parseInline(g.emFirst) }, ...parseInline(g.thenStrong)] });
    else if (g.strongFirst) out.push({ kind: "em", children: [{ kind: "strong", children: parseInline(g.strongFirst) }, ...parseInline(g.thenEm)] });
    else if (g.both) out.push({ kind: "strong", children: [{ kind: "em", children: parseInline(g.both) }] });
    else if (g.strong) out.push({ kind: "strong", children: parseInline(g.strong) });
    else if (g.em) out.push({ kind: "em", children: parseInline(g.em) });
    else if (g.s) out.push({ kind: "s", children: parseInline(g.s) });
    else out.push({ kind: HTML_KIND[g.tag as keyof typeof HTML_KIND], children: parseInline(g.tagged) });
  }
  plain(text.slice(at));
  return out;
}

// ---------- Blocks ----------

// Checked without patterns that backtrack: a long line of spaces must not freeze the page.
const isTableRow = (l: string) => { const t = l.trim(); return t.length > 1 && t.startsWith("|") && t.endsWith("|"); };
const isTableRule = (l: string) => isTableRow(l) && cells(l).every((c) => /^:?-{2,}:?$/.test(c));
// A cell can hold an escaped pipe (\|), which is not a cell boundary. It stays escaped, like the rest of the cell's Markdown.
const cells = (l: string) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim());

const HEADING = /^ {0,3}(#{2,5}) (.*)$/;
/** Lists and quotes deeper than this are kept as text, so hostile text can't overflow the stack. */
const MAX_DEPTH = 20;
const QUOTE = /^ {0,3}> ?/;
// An item can be empty: the editor writes a bare marker for one.
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(\s+(?=\S)|\s*$)/;
const indentOf = (l: string) => l.length - l.trimStart().length;
const isBlank = (l: string | undefined) => l === undefined || !l.trim();

/** Whether a line ends the paragraph above it. A number ends one only when it starts a list at 1, so "in\n2026. Then" stays text. */
function interrupts(lines: string[], i: number): boolean {
  const l = lines[i];
  const item = l.match(ITEM);
  return HEADING.test(l) || QUOTE.test(l) || Boolean(item && item[0].length < l.length && (/^\D/.test(item[2]) || parseInt(item[2], 10) === 1))
    || (isTableRow(l) && isTableRule(lines[i + 1] ?? ""));
}

export function parseBlocks(text: string, depth = 0): Block[] {
  if (depth > MAX_DEPTH) return text.trim() ? [{ kind: "p", text: text.trim() }] : [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (isBlank(line)) { i += 1; continue; }

    const heading = line.match(HEADING);
    if (heading) {
      out.push({ kind: `h${heading[1].length}` as "h2" | "h3" | "h4" | "h5", text: heading[2].trim() });
      i += 1;
      continue;
    }

    if (isTableRow(line) && isTableRule(lines[i + 1] ?? "")) {
      const rows = [cells(line)];
      for (i += 2; i < lines.length && isTableRow(lines[i]); i += 1) rows.push(cells(lines[i]));
      out.push({ kind: "table", rows });
      continue;
    }

    if (QUOTE.test(line)) {
      const inner: string[] = [];
      for (; i < lines.length && QUOTE.test(lines[i]); i += 1) inner.push(lines[i].replace(QUOTE, ""));
      out.push({ kind: "quote", blocks: parseBlocks(inner.join("\n"), depth + 1) });
      continue;
    }

    const first = line.match(ITEM);
    if (first) {
      const base = first[1].length;
      const ordered = /^\d/.test(first[2]);
      const start = ordered ? parseInt(first[2], 10) : 1;
      const items: Block[][] = [];
      // One round per item: its first line, then every line that belongs under it.
      for (let m: RegExpMatchArray | null = first; m; ) {
        const width = m[0].length;
        const own = [lines[i].slice(width)];
        // How far the lines under this item are indented, from the first of them, so deeper lists keep their own indent.
        let cut = 0;
        i += 1;
        while (i < lines.length) {
          if (isBlank(lines[i])) {
            let next = i;
            while (next < lines.length && isBlank(lines[next])) next += 1;
            if (next === lines.length || indentOf(lines[next]) < base + 2) break;
            for (; i < next; i += 1) own.push("");
          } else if (indentOf(lines[i]) >= base + 2) {
            cut ||= Math.min(indentOf(lines[i]), width);
            own.push(lines[i].slice(Math.min(indentOf(lines[i]), cut)));
            i += 1;
          } else if (!isBlank(lines[i - 1]) && !ITEM.test(lines[i]) && !interrupts(lines, i)) {
            own.push(lines[i].trimStart()); // a wrapped line of the same item
            i += 1;
          } else break;
        }
        items.push(parseBlocks(own.join("\n"), depth + 1));
        // The next item of this list may come after a blank line. A list of the other kind is a new list.
        let next = i;
        while (next < lines.length && isBlank(lines[next])) next += 1;
        m = lines[next]?.match(ITEM) ?? null;
        if (m && /^\d/.test(m[2]) === ordered) i = next;
        else m = null;
      }
      out.push(ordered ? { kind: "ol", items, ...(start !== 1 ? { start } : {}) } : { kind: "ul", items });
      continue;
    }

    const para = [line.trim()];
    for (i += 1; i < lines.length && !isBlank(lines[i]) && !interrupts(lines, i); i += 1) para.push(lines[i].trim());
    out.push({ kind: "p", text: para.join("\n") });
  }
  return out;
}

/** The blocks written back as Markdown, numbered from the list's own start. */
export function blocksToMarkdown(blocks: Block[]): string {
  return blocks.map(blockToMarkdown).join("\n\n");
}

function blockToMarkdown(b: Block): string {
  switch (b.kind) {
    case "h2": case "h3": case "h4": case "h5": return `${"#".repeat(Number(b.kind[1]))} ${b.text}`;
    case "p": return b.text.replace(/\n/g, " ");
    case "quote": return blocksToMarkdown(b.blocks).split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n");
    case "table": {
      const row = (cs: string[]) => `| ${cs.join(" | ")} |`;
      return [row(b.rows[0]), row(b.rows[0].map(() => "---")), ...b.rows.slice(1).map(row)].join("\n");
    }
    default: return b.items.map((item, n) => {
      const mark = b.kind === "ol" ? `${(b.start ?? 1) + n}. ` : "- ";
      // A list right under its item's text needs no blank line; anything else does.
      const body = item.map((x, k) => (k === 0 ? "" : x.kind === "ul" || x.kind === "ol" ? "\n" : "\n\n") + blockToMarkdown(x)).join("");
      return mark + body.split("\n").map((l, k) => (k === 0 || !l ? l : " ".repeat(mark.length) + l)).join("\n");
    }).join("\n");
  }
}
