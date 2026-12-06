/** Escape text for a SQL LIKE / ILIKE pattern, so `%`, `_` and `\` match themselves and are not wildcards. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, "\\$&");
}
