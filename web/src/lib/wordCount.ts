/** Words of text, not of Markdown: link addresses and the marks around headings, lists, quotes and emphasis are left out. */
export function countWords(markdown: string): number {
  const plain = markdown
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^[ \t]*(?:>[ \t]*)*(?:(?:#{1,6}|[-*]|\d+[.)])\s+)?/gm, "")
    .replace(/<\/?u>|~~/g, "")
    .replace(/\*\*?|\\|\|/g, " ");
  const trimmed = plain.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}
