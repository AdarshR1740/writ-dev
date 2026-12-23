/** The beats of a post: its planned order, kept in the structure of its one section. Spec: docs/specs/post-beats.md. */
export interface Beat {
  /** Only on this page, to tell the rows apart. */
  id: string;
  name: string;
  /** What goes there. */
  note: string;
}

// The database keeps the same limits (save_outline).
export const MAX_BEATS = 8;
export const BEAT_NAME_MAX = 60;
export const BEAT_LINE_MAX = 300;

const newId = () => Math.random().toString(36).slice(2, 9);
export const blankBeat = (): Beat => ({ id: newId(), name: "", note: "" });

/** The beats in a section's saved structure. Blocks of any other kind are not beats. */
export const beatsOf = (structure: unknown): Beat[] =>
  (Array.isArray(structure) ? structure as { type?: string; name?: string; note?: string }[] : [])
    .filter((b) => b.type === "beat").map((b) => ({ id: newId(), name: b.name ?? "", note: b.note ?? "" }));

/** What gets saved: every row with a name or a line. */
export const savableBeats = (beats: Beat[]) =>
  beats.map((b) => ({ type: "beat", name: b.name.trim(), note: b.note.trim() })).filter((b) => b.name || b.note);

/** The same, as one comparable string: equal means there is nothing new to save. */
export const beatsSig = (beats: Beat[]) => JSON.stringify(savableBeats(beats).map((b) => [b.name, b.note]));

/** Why the beats can't be confirmed yet, or null. */
export function beatsProblem(beats: Beat[]): string | null {
  if (beats.some((b) => b.note.trim() && !b.name.trim())) return "Give this beat a name.";
  return beats.some((b) => b.note.trim()) ? null : "Fill in at least one beat first.";
}
