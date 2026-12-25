import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { EditorContent, useEditor, useEditorState, type Command, type Editor } from "@tiptap/react";
import { Markdown } from "@tiptap/markdown";
import { Placeholder } from "@tiptap/extensions";
import { Selection } from "@tiptap/pm/state";
import { richExtensions } from "../lib/richExtensions";
import { closeFind, FindReplace, findStatus, openFind, replaceAll, replaceCurrent, setFindQuery, stepFind } from "../lib/findReplace";
import { FlagMarks, replacePassage, setFlagMarks, showFlag, type FlagMark } from "../lib/flagMarks";
import type { HeadingLevel } from "../lib/headingRule";

/**
 * A word-processor-style editor for a section's text. It shows headings, lists, quotes, links, tables and text formatting as
 * they will look, and keeps Markdown underneath (what is saved, checked and exported), so nothing about the rest of the
 * app changes. The section's own title (its H2) is edited separately, above it.
 */
export interface RichEditorHandle {
  /** The whole text as the editor writes it (its own Markdown form, which can differ in small ways from what was stored). */
  markdown: () => string;
  /** The Markdown of the selected passage, or "" when nothing is selected. */
  selection: () => string;
  /** The part of the text the cursor is in: from its heading to the next heading at the same or a higher level. */
  part: () => { title: string; markdown: string } | null;
  /** Puts Markdown in place of a passage, as one step to undo. Says whether the passage was there. */
  replace: (passage: string, replacement: string) => boolean;
  /** Brings a marked passage to the middle of the window, and makes its mark stronger. */
  showFlag: (id: string) => void;
}

/** A toolbar icon. Defined here, not inside the editor, so React doesn't remount it on every render. */
function Icon({ children }: { children: React.ReactNode }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: "block", margin: "0 auto" }}>{children}</svg>
  );
}

/**
 * The text style menu: normal text, or one of the headings this section may use. The choices look like what they make.
 * Arrow keys move through it, Escape closes it.
 */
function StyleMenu({ current, headings, disabled, onPick }: {
  /** The heading level at the cursor, or 0 for normal text. */
  current: number;
  headings: HeadingLevel[];
  disabled: boolean;
  onPick: (level: HeadingLevel | 0) => void;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const name = (level: number) => (level ? `Heading ${level}` : "Normal text");
  useEffect(() => {
    if (open) (list.current?.querySelector<HTMLElement>('[aria-checked="true"]') ?? list.current?.querySelector<HTMLElement>("button"))?.focus();
  }, [open]);
  function onKeyDown(e: React.KeyboardEvent) {
    if (!open) return;
    if (e.key === "Escape") { e.stopPropagation(); setOpen(false); button.current?.focus(); return; }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const items = [...(list.current?.querySelectorAll<HTMLElement>("button") ?? [])];
    items[(items.indexOf(document.activeElement as HTMLElement) + step + items.length) % items.length]?.focus();
  }
  return (
    <span className="rich-style" onKeyDown={onKeyDown} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false); }}>
      <button ref={button} type="button" className="rich-tool rich-style-button" title="Text style" aria-label={`Text style: ${name(current)}`} aria-haspopup="menu" aria-expanded={open}
        disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen((o) => !o)}>
        <span>{name(current)}</span><Icon><path d="M7 10l5 5 5-5"/></Icon>
      </button>
      {open && (
        <div ref={list} className="more-menu-list rich-style-list" role="menu" aria-label="Text style">
          {([0, ...headings] as const).map((level) => (
            <button key={level} type="button" role="menuitemradio" aria-checked={level === current} className={`rich-style-item level-${level}`}
              onMouseDown={(e) => e.preventDefault()} onClick={() => { setOpen(false); onPick(level); }}>{name(level)}</button>
          ))}
        </div>
      )}
    </span>
  );
}

/** The largest table the size grid offers. The table's own buttons add more rows and columns. */
const MAX_TABLE = 10;

/**
 * The table button: a grid to pick the size of the new table, which grows as you reach its edge. Point and click, or use the
 * arrow keys and Enter; Escape closes it.
 */
function TableMenu({ on, disabled, onPick }: { on: boolean; disabled: boolean; onPick: (cols: number, rows: number) => void }) {
  const [size, setSize] = useState<{ cols: number; rows: number } | null>(null);
  // Moves the grid left when it would not fit between the button and the edge of the screen at its largest.
  const [shift, setShift] = useState(0);
  const menu = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const grid = useRef<HTMLButtonElement>(null);
  const open = size !== null;
  useEffect(() => {
    if (!open) return;
    grid.current?.focus();
    // A press anywhere else closes it. Losing the focus is not enough: the toolbar's buttons do not take it.
    const close = (e: PointerEvent) => { if (!menu.current?.contains(e.target as Node)) setSize(null); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  const shown = (n: number) => Math.min(MAX_TABLE, Math.max(5, n + 1));
  // The square under the pointer, or the size already picked (the keyboard, or the gap between two squares).
  const at = (target: EventTarget) => {
    const { col, row } = (target as HTMLElement).dataset;
    return col && row ? { cols: Number(col), rows: Number(row) } : size!;
  };
  function toggle() {
    setShift(Math.min(0, document.documentElement.clientWidth - 260 - (button.current?.getBoundingClientRect().left ?? 0)));
    setSize(open ? null : { cols: 1, rows: 1 });
    if (open) button.current?.focus();
  }
  function onKeyDown(e: React.KeyboardEvent) {
    if (!size) return;
    if (e.key === "Escape") { e.stopPropagation(); setSize(null); button.current?.focus(); return; }
    const step = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
    if (!step) return;
    e.preventDefault();
    const within = (n: number) => Math.min(MAX_TABLE, Math.max(1, n));
    setSize({ cols: within(size.cols + step[0]), rows: within(size.rows + step[1]) });
  }
  return (
    <span ref={menu} className="rich-style" onKeyDown={onKeyDown} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSize(null); }}>
      <button ref={button} type="button" className={`rich-tool${on ? " on" : ""}`} title="Insert a table" aria-label="Insert a table" aria-haspopup="dialog" aria-expanded={open}
        disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={toggle}>
        <Icon><rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M3 10h18M3 15h18M9 4v16M15 4v16"/></Icon>
      </button>
      {size && (
        <div className="more-menu-list rich-table-menu" role="dialog" aria-label="Table size" style={{ left: shift }} onMouseDown={(e) => e.preventDefault()}>
          <button ref={grid} type="button" className="rich-table-grid" aria-label="Insert this table. The arrow keys change its size." style={{ gridTemplateColumns: `repeat(${shown(size.cols)}, 18px)` }}
            onMouseMove={(e) => { const to = at(e.target); if (to.cols !== size.cols || to.rows !== size.rows) setSize(to); }}
            onClick={(e) => { const { cols, rows } = at(e.target); setSize(null); onPick(cols, rows); }}>
            {Array.from({ length: shown(size.rows) * shown(size.cols) }, (_, i) => {
              const col = (i % shown(size.cols)) + 1;
              const row = Math.floor(i / shown(size.cols)) + 1;
              return <span key={`${col}-${row}`} data-col={col} data-row={row} className={col <= size.cols && row <= size.rows ? "on" : undefined} />;
            })}
          </button>
          <span className="small" role="status" aria-label={`${size.cols} columns, ${size.rows} rows`}>{size.cols} × {size.rows}</span>
        </div>
      )}
    </span>
  );
}

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

/** The find and replace box. The search itself is in the editor (lib/findReplace.ts); this shows it and drives it. */
function FindBox({ editor, find }: { editor: Editor; find: NonNullable<ReturnType<typeof findStatus>> }) {
  const input = useRef<HTMLInputElement>(null);
  const [replacement, setReplacement] = useState("");
  // What Replace all just did, shown in place of the count until the next action or change to the text (an undo, say).
  const [replaced, setReplaced] = useState<{ count: number; doc: Editor["state"]["doc"] } | null>(null);
  useEffect(() => { input.current?.focus(); input.current?.select(); }, [find.opened]);
  const none = find.total === 0;
  const act = (run: () => void) => { setReplaced(null); run(); };
  // With no match left the button just clicked is disabled and would drop the focus, and with it Escape and Ctrl+H.
  const keepFocus = () => { if (!findStatus(editor)?.total) input.current?.focus(); };
  const status = replaced?.doc === editor.state.doc ? `${replaced.count} replaced` : !find.query ? "" : none ? "No results" : `${find.current} of ${find.total}`;
  return (
    <div className="rich-find" role="group" aria-label="Find and replace"
      onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeFind(editor, true); } }}>
      <div className="rich-find-row">
        <label><span>Find</span>
          <input ref={input} type="text" value={find.query} onChange={(e) => act(() => setFindQuery(editor, e.target.value))}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); act(() => stepFind(editor, e.shiftKey ? -1 : 1)); } }} />
        </label>
        <span className="rich-find-count small" role="status">{status}</span>
        <button type="button" className="rich-tool" title="Previous match (Shift+Enter)" aria-label="Previous match" disabled={none} onClick={() => act(() => stepFind(editor, -1))}><Icon><path d="M7 14l5-5 5 5"/></Icon></button>
        <button type="button" className="rich-tool" title="Next match (Enter)" aria-label="Next match" disabled={none} onClick={() => act(() => stepFind(editor, 1))}><Icon><path d="M7 10l5 5 5-5"/></Icon></button>
        <span className="spacer" />
        <button type="button" className="btn btn-small btn-quiet" onClick={() => closeFind(editor, true)}>Close</button>
      </div>
      <div className="rich-find-row">
        <label><span>Replace with</span>
          <input type="text" value={replacement} onChange={(e) => setReplacement(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); act(() => replaceCurrent(editor, replacement)); } }} />
        </label>
        <button type="button" className="btn btn-small" disabled={none} onClick={() => { act(() => replaceCurrent(editor, replacement)); keepFocus(); }}>Replace</button>
        <button type="button" className="btn btn-small" disabled={none} onClick={() => { const count = replaceAll(editor, replacement); setReplaced({ count, doc: editor.state.doc }); keepFocus(); }}>Replace all</button>
      </div>
    </div>
  );
}

/** Whether the cursor's nearest list is bulleted or numbered: a list can sit inside one of the other kind. */
function nearestList(editor: Editor): "bulletList" | "orderedList" | null {
  const { $from } = editor.state.selection;
  for (let d = $from.depth; d > 0; d -= 1) {
    const name = $from.node(d).type.name;
    if (name === "bulletList" || name === "orderedList") return name;
  }
  return null;
}

/** Turns the headings in the selection into normal text. Lists and quotes around them stay. */
const headingsToText: Command = ({ state, tr, dispatch }) => {
  if (dispatch) {
    state.doc.nodesBetween(tr.selection.from, tr.selection.to, (node, pos) => {
      if (node.type.name === "heading") tr.setNodeMarkup(pos, state.schema.nodes.paragraph);
    });
  }
  return true;
};

/** How much of the window, in pixels, the bars that stay on screen can cover at the top and the bottom. */
const COVERED = { top: 110, bottom: 110, left: 0, right: 0 };

const NO_MARKS: FlagMark[] = [];

export function RichEditor({ value, onChange, readOnly = false, paused = false, headings = [3, 4, 5], placeholder, label, status, marks = NO_MARKS, handleRef }: {
  /** The section's text, as Markdown. */
  value: string;
  onChange: (markdown: string) => void;
  readOnly?: boolean;
  /** Takes no typing for a moment (the section is being marked written). The toolbar stays, so the text does not jump. */
  paused?: boolean;
  /** The headings the style menu offers (see lib/headingRule.ts). None: no style menu, unless the text already has a heading to turn back into text. */
  headings?: HeadingLevel[];
  placeholder?: string;
  label: string;
  /** Whether the text is saved, shown at the end of the toolbar, which stays in view while the text scrolls. */
  status?: string;
  /** The passages to underline, one for each open flag of the checks. */
  marks?: FlagMark[];
  /** Lets the screen ask what is selected, or which part the cursor is in (for revising just that). */
  handleRef?: Ref<RichEditorHandle>;
}) {
  // The last Markdown this editor gave out: a different `value` coming in is a change from outside (a fix accepted, a
  // link removed, an AI draft), and is loaded into the editor.
  const emitted = useRef(value);
  const [linkBox, setLinkBox] = useState<string | null>(null);

  const editor = useEditor({
    extensions: [...richExtensions(), FindReplace, FlagMarks, Markdown, Placeholder.configure({ placeholder: placeholder ?? "" })],
    content: value,
    contentType: "markdown",
    editable: !readOnly && !paused,
    immediatelyRender: true,
    editorProps: {
      attributes: { "aria-label": label, role: "textbox", "aria-multiline": "true" },
      // The toolbar above and the bar below stay on screen over the text: the line being typed is scrolled clear of them.
      scrollThreshold: COVERED, scrollMargin: COVERED,
    },
    onUpdate: ({ editor: e, transaction }) => {
      // A click can make the editor add the empty line it keeps after a table. That is not an edit: it goes out with the next one.
      if (!transaction.docChanged) return;
      const md = e.getMarkdown();
      emitted.current = md;
      onChange(md);
    },
  });

  useEffect(() => {
    if (!editor) return;
    // Without `false` this reports a change, though nobody typed: the section would be locked, saved, and its checks go out of date.
    editor.setEditable(!readOnly && !paused, false);
    if (readOnly || paused) closeFind(editor);
  }, [editor, readOnly, paused]);

  // The screen makes the list anew each time it is drawn. The marks are drawn again only when something in it is different.
  const marked = JSON.stringify(marks);
  useEffect(() => { if (editor) setFlagMarks(editor, marks); }, [editor, marked]);

  useImperativeHandle(handleRef, () => {
    const markdownOf = (nodes: unknown[]): string => editor?.markdown?.serialize({ type: "doc", content: nodes as never[] }).trim() ?? "";
    return {
      markdown: () => editor?.getMarkdown() ?? "",
      replace: (passage, replacement) => Boolean(editor && replacePassage(editor, passage, replacement)),
      showFlag: (id) => { if (editor) showFlag(editor, id); },
      selection: () => {
        if (!editor || editor.state.selection.empty) return "";
        const { from, to } = editor.state.selection;
        const fragment = editor.state.doc.slice(from, to).content;
        const content = fragment.toJSON() as unknown[] | null;
        if (!content) return "";
        // A selection inside one paragraph or heading is bare text; it is wrapped as a paragraph so it can be written out.
        return markdownOf(fragment.firstChild?.isInline ? [{ type: "paragraph", content }] : content);
      },
      part: () => {
        if (!editor) return null;
        const doc = editor.state.doc;
        if (doc.childCount === 0) return null;
        const levelOf = (i: number) => (doc.child(i).type.name === "heading" ? (doc.child(i).attrs.level as number) : 0);
        let start = Math.min(editor.state.selection.$from.index(0), doc.childCount - 1);
        while (start > 0 && levelOf(start) === 0) start -= 1;
        const startLevel = levelOf(start);
        let end = start + 1;
        while (end < doc.childCount) {
          const level = levelOf(end);
          if (level > 0 && (startLevel === 0 || level <= startLevel)) break;
          end += 1;
        }
        const nodes: unknown[] = [];
        for (let i = start; i < end; i += 1) nodes.push(doc.child(i).toJSON());
        return { title: startLevel > 0 ? doc.child(start).textContent : "The opening", markdown: markdownOf(nodes) };
      },
    };
  }, [editor]);

  useEffect(() => {
    if (!editor || value === emitted.current) return;
    emitted.current = value;
    // The editor's own form of the text it already holds: nothing to load, and the selection stays.
    if (value === editor.getMarkdown()) return;
    // New content sends the cursor to the end, so it is put back where it was, or as near as the new text allows.
    const at = editor.state.selection.from;
    editor.chain().setContent(value, { contentType: "markdown", emitUpdate: false })
      .command(({ tr }) => { tr.setSelection(Selection.near(tr.doc.resolve(Math.min(at, tr.doc.content.size)))); return true; }).run();
  }, [editor, value]);

  // Which tools are on at the cursor, so the toolbar shows them pressed.
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      heading: e?.isActive("heading") ? (e.getAttributes("heading").level as number) : 0,
      bold: e?.isActive("bold") ?? false,
      italic: e?.isActive("italic") ?? false,
      underline: e?.isActive("underline") ?? false,
      strike: e?.isActive("strike") ?? false,
      quote: e?.isActive("blockquote") ?? false,
      list: e ? nearestList(e) : null,
      canIndent: e?.can().sinkListItem("listItem") ?? false,
      canOutdent: e?.can().liftListItem("listItem") ?? false,
      link: e?.isActive("link") ?? false,
      table: e?.isActive("table") ?? false,
      find: e ? findStatus(e) : null,
      canUndo: e?.can().undo() ?? false,
      canRedo: e?.can().redo() ?? false,
    }),
  });

  if (!editor) return null;
  // A table cell is one line of Markdown: it can hold text formatting and links, not headings, lists or quotes.
  const inTable = state?.table ?? false;
  const chain = () => editor.chain().focus();
  const tool = (on: boolean, title: string, run: () => void, face: React.ReactNode, disabled = false) => (
    <button type="button" className={`rich-tool${on ? " on" : ""}`} title={title} aria-label={title} aria-pressed={on} disabled={disabled || paused}
      onMouseDown={(e) => e.preventDefault()} onClick={run}>{face}</button>
  );

  function openLinkBox() {
    setLinkBox(editor!.getAttributes("link").href ?? "");
  }
  function applyLink() {
    const url = (linkBox ?? "").trim();
    if (!url) chain().extendMarkRange("link").unsetLink().run();
    // An address typed without a scheme (example.com) gets https://; one with a scheme is left as typed.
    else chain().extendMarkRange("link").setLink({ href: /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}` }).run();
    setLinkBox(null);
  }

  return (
    <div className={`rich${readOnly ? " is-readonly" : ""}`}
      // Ctrl+H, in the text or in the box itself, where it keeps the search. Mac uses these keys to delete, so there it is only the button.
      onKeyDown={(e) => {
        if (readOnly || paused || isMac || !e.ctrlKey || e.altKey || e.shiftKey || e.metaKey || e.key.toLowerCase() !== "h") return;
        e.preventDefault();
        openFind(editor, !editor.view.dom.contains(e.target as Node));
      }}>
      {!readOnly && (
        <div className="rich-top">
          <div className="rich-toolbar" role="toolbar" aria-label="Formatting">
            {(headings.length > 0 || Boolean(state?.heading)) && <><StyleMenu current={state?.heading ?? 0} headings={headings} disabled={inTable || paused}
              onPick={(level) => (level ? chain().setHeading({ level }).run() : chain().command(headingsToText).run())} />
            <span className="rich-sep" aria-hidden="true" /></>}
            {tool(state?.bold ?? false, "Bold (Ctrl+B)", () => chain().toggleBold().run(), <strong>B</strong>)}
            {tool(state?.italic ?? false, "Italic (Ctrl+I)", () => chain().toggleItalic().run(), <em>I</em>)}
            {tool(state?.underline ?? false, "Underline (Ctrl+U)", () => chain().toggleUnderline().run(), <u>U</u>)}
            {tool(state?.strike ?? false, "Strikethrough (Ctrl+Shift+S)", () => chain().toggleStrike().run(), <s>S</s>)}
            {tool(state?.link ?? false, "Link", openLinkBox, <Icon><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/></Icon>)}
            {tool(state?.quote ?? false, "Quote (Ctrl+Shift+B)", () => chain().toggleBlockquote().run(), <Icon><path d="M10 7H5v6h5V7zM10 13c0 2.5-1.5 4-4 4.5M20 7h-5v6h5V7zM20 13c0 2.5-1.5 4-4 4.5"/></Icon>, inTable)}
            <span className="rich-sep" aria-hidden="true" />
            {tool(false, "Decrease list indent (Shift+Tab)", () => chain().liftListItem("listItem").run(), <Icon><path d="M4 5h16M12 10h8M12 14h8M4 19h16M8 9l-3.5 3L8 15"/></Icon>, !(state?.canOutdent ?? false))}
            {tool(false, "Increase list indent (Tab)", () => chain().sinkListItem("listItem").run(), <Icon><path d="M4 5h16M12 10h8M12 14h8M4 19h16M4.5 9L8 12l-3.5 3"/></Icon>, !(state?.canIndent ?? false))}
            <span className="rich-sep" aria-hidden="true" />
            {tool(state?.list === "bulletList", "Bulleted list (Ctrl+Shift+8)", () => chain().toggleBulletList().run(), <Icon><circle cx="4" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="4" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="4" cy="18" r="1.2" fill="currentColor" stroke="none"/><path d="M9 6h11M9 12h11M9 18h11"/></Icon>, inTable)}
            {tool(state?.list === "orderedList", "Numbered list (Ctrl+Shift+7)", () => chain().toggleOrderedList().run(), <Icon><path d="M10 6h10M10 12h10M10 18h10"/><path d="M3.5 5l1.5-1v4M3.5 11.5c0-1.2 2.2-1.2 2.2 0 0 .9-2.2 1.6-2.2 2.5h2.4M3.5 16.5h2.2l-1 1.3c.8 0 1.2.5 1.2 1.1 0 .8-.8 1.1-2.4.9" strokeWidth="1.2"/></Icon>, inTable)}
            <span className="rich-sep" aria-hidden="true" />
            <TableMenu disabled={inTable || paused} on={inTable} onPick={(cols, rows) => chain().insertTable({ rows, cols, withHeaderRow: true }).run()} />
            <span className="rich-sep" aria-hidden="true" />
            {tool(false, "Clear formatting (links and lists stay)", () => chain().unsetBold().unsetItalic().unsetUnderline().unsetStrike().command(headingsToText).run(), <Icon><path d="M6 5h12M12 5l-2.5 14M4 4l16 16"/></Icon>)}
            <span className="rich-sep" aria-hidden="true" />
            {tool(false, "Undo (Ctrl+Z)", () => chain().undo().run(), "↶", !(state?.canUndo ?? false))}
            {tool(false, "Redo (Ctrl+Y)", () => chain().redo().run(), "↷", !(state?.canRedo ?? false))}
            <span className="rich-sep" aria-hidden="true" />
            {tool(!!state?.find, "Find and replace (Ctrl+H)", () => (state?.find ? closeFind(editor, true) : openFind(editor)), <Icon><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/></Icon>)}
            {state?.table && !paused && (
              <>
                <span className="rich-sep" aria-hidden="true" />
                <button type="button" className="rich-tool wide" onMouseDown={(e) => e.preventDefault()} onClick={() => chain().addRowAfter().run()}>+ Row</button>
                <button type="button" className="rich-tool wide" onMouseDown={(e) => e.preventDefault()} onClick={() => chain().addColumnAfter().run()}>+ Column</button>
                <button type="button" className="rich-tool wide" onMouseDown={(e) => e.preventDefault()} onClick={() => chain().deleteRow().run()}>− Row</button>
                <button type="button" className="rich-tool wide" onMouseDown={(e) => e.preventDefault()} onClick={() => chain().deleteColumn().run()}>− Column</button>
                <button type="button" className="rich-tool wide danger" onMouseDown={(e) => e.preventDefault()} onClick={() => chain().deleteTable().run()}>Delete table</button>
              </>
            )}
            {status && <span className="rich-status small">{status}</span>}
          </div>
          {state?.find && <FindBox editor={editor} find={state.find} />}
        </div>
      )}
      {linkBox !== null && !readOnly && !paused && (
        <div className="rich-link-box">
          <input type="url" autoFocus value={linkBox} placeholder="https://…" aria-label="Link address"
            onChange={(e) => setLinkBox(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applyLink(); } if (e.key === "Escape") setLinkBox(null); }} />
          <button type="button" className="btn btn-small btn-primary" onClick={applyLink}>{linkBox.trim() ? "Apply" : "Remove link"}</button>
          <button type="button" className="btn btn-small btn-quiet" onClick={() => setLinkBox(null)}>Cancel</button>
        </div>
      )}
      <div
        className="rich-body"
        // Ctrl or Cmd + click opens a link; a plain click only puts the cursor in it. A read-only section opens it on a plain click.
        onClick={(e) => {
          const a = (e.target as HTMLElement).closest("a");
          if (a && (readOnly || e.ctrlKey || e.metaKey)) { e.preventDefault(); window.open(a.getAttribute("href") ?? "", "_blank", "noreferrer"); }
        }}
      >
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
