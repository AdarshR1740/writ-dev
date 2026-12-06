/**
 * Pieces this tab is deleting right now. The autosaves on the outline and writing steps check it, so none starts (or shows an
 * error) for a piece that is going away. Cleared again if the delete fails.
 */
const deleting = new Set<string>();

export const markDeleting = (pieceId: string) => { deleting.add(pieceId); };
export const unmarkDeleting = (pieceId: string) => { deleting.delete(pieceId); };
export const isDeleting = (pieceId: string) => deleting.has(pieceId);
