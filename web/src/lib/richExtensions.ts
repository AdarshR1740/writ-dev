import StarterKit from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import { Extension, type Extensions } from "@tiptap/react";

/**
 * In a list, Tab always belongs to the list. Without this, Tab on an item that can't go deeper (the first one) would leave the
 * editor. Outside lists Tab still moves on through the page. The list and table keys run first, at their normal priority.
 */
const TabStaysInList = Extension.create({
  name: "tabStaysInList",
  priority: 10,
  addKeyboardShortcuts() {
    return { Tab: () => this.editor.isActive("listItem") };
  },
});

/**
 * What the section editor can hold, and so what its Markdown can say: headings, nested lists, quotes, links, tables,
 * bold, italic, underline (written as <u>) and strikethrough. Nothing the export can't carry (code, divider lines). The
 * section's own title is not part of the text: it is edited above the editor. H2 is always read, but the style menu only
 * offers it where the title is the piece's H1 (see lib/headingRule.ts).
 */
export const richExtensions = (): Extensions => [
  StarterKit.configure({
    heading: { levels: [2, 3, 4, 5] },
    code: false,
    codeBlock: false,
    horizontalRule: false,
    // Links are opened with Ctrl or Cmd + click (or from the list under the editor), not by a plain click.
    link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: "noreferrer", target: "_blank" } },
  }),
  TableKit.configure({ table: { resizable: false } }),
  TabStaysInList,
];
