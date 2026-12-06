/** What a delete call returns: the rows it removed (`.delete().select("id")`) or an error. */
export type DeleteResult = { data: { id: string }[] | null; error: { message: string } | null };

/**
 * Delete one piece. Row security hides a row the user may not delete and answers with no error and no rows, so an empty
 * answer is a refusal, not a success.
 */
export async function deletePiece(run: () => PromiseLike<DeleteResult>): Promise<void> {
  const { data, error } = await run();
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) throw new Error("The piece was not deleted. It may already be gone, or you may not be allowed to delete it.");
}

export type LockRow = { holder_client: string; holder_label: string; expires_at: string };

/** Names of the other people or Claude connections who hold a live edit lock on the piece. Deleting would destroy their unsaved work. */
export function otherHolders(rows: LockRow[], myClient: string, now: Date): string[] {
  const names = rows.filter((r) => r.holder_client !== myClient && Date.parse(r.expires_at) > now.getTime()).map((r) => r.holder_label);
  return [...new Set(names)];
}

/** What happens to the version link, in words. `revisedBy` is the newer version of this piece, if any; `version` is this one. */
export function versionNote(version: number, revisedBy: string | null): string | null {
  if (revisedBy) return `A newer version revises this one. Deleting v${version} leaves that version with no earlier version to look back on.`;
  if (version > 1) return `This is a revision. Deleting it makes the earlier version the live one again.`;
  return null;
}

/** The smallest part of the Supabase client that the delete uses, so a test can stand in for it. */
export type PieceTable = { from(table: "pieces"): { delete(): { eq(column: "id", value: string): { select(columns: "id"): PromiseLike<DeleteResult> } } } };

/** Delete the piece with this id: exactly one row, matched by id, and ask for the removed row back so a refusal shows. */
export const deletePieceById = (client: PieceTable, id: string) => deletePiece(() => client.from("pieces").delete().eq("id", id).select("id"));
