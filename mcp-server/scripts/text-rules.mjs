// How a file of the app's export rules becomes a file of this server. Used by export-text-rules.mjs and by its test.

/** The app's file, and its copy in src/. */
export const COPIES = [["sectionMarkdown.ts", "section-markdown.ts"], ["exportText.ts", "export-text.ts"]];

export function copyOf(from, source) {
  const text = source.replace(/\r\n/g, "\n").replaceAll('from "./sectionMarkdown"', 'from "./section-markdown.js"');
  const other = [...text.matchAll(/from "([^"]+)"/g)].map((m) => m[1]).filter((x) => x !== "./section-markdown.js");
  if (other.length) throw new Error(`${from} imports ${other.join(", ")}: the export rules may import only each other.`);
  return `// GENERATED from web/src/lib/${from} in the Writ app by scripts/export-text-rules.mjs. Do not edit here:\n// change it in the app, then run the script again.\n\n${text}`;
}
