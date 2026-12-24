/** Small choices about the screen, kept in this browser. With no storage, nothing is remembered and the defaults apply. */
export function remembered(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function remember(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* not remembered */ }
}
