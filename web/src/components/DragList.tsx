import { useState, type DragEvent } from "react";

/** The row being dragged. Kept apart from dragList, so a page can call this before its data has loaded. */
export const useDragId = () => useState<string | null>(null);

/**
 * Reordering rows by dragging them by their grip. Spread `list`, `row(id)` and `grip(id)` on the three elements. `onMove` gets
 * the place of the dragged row and of the row under the pointer, once the pointer is past that row's middle.
 */
export function dragRows([dragId, setDragId]: ReturnType<typeof useDragId>, ids: string[], onMove: (from: number, to: number) => void) {
  function dragOver(overId: string, y: number, box: DOMRect) {
    const from = ids.findIndex((id) => id === dragId);
    const to = ids.findIndex((id) => id === overId);
    if (from < 0 || from === to) return;
    const middle = box.top + box.height / 2;
    if (from < to ? y < middle : y > middle) return;
    onMove(from, to);
  }
  const allow = (e: DragEvent) => { if (dragId) e.preventDefault(); };
  return {
    list: { onDragOver: allow, onDrop: allow },
    row: (id: string) => ({
      className: dragId === id ? "dragging" : undefined,
      onDragOver: (e: DragEvent<HTMLLIElement>) => { if (dragId) dragOver(id, e.clientY, e.currentTarget.getBoundingClientRect()); },
    }),
    grip: (id: string) => ({ id, onStart: () => setDragId(id), onEnd: () => setDragId(null) }),
  };
}

/** The same for a plain list, where the dragged item takes the place of the one under the pointer. */
export function dragList<T extends { id: string }>(state: ReturnType<typeof useDragId>, items: T[], onMove: (items: T[]) => void) {
  return dragRows(state, items.map((e) => e.id), (from, to) => {
    const next = [...items];
    next.splice(to, 0, ...next.splice(from, 1));
    onMove(next);
  });
}

export function DragGrip({ id, disabled, onStart, onEnd }: { id: string; disabled: boolean; onStart: () => void; onEnd: () => void }) {
  return (
    <span className="scope-grip" draggable={!disabled} title="Drag to reorder" aria-hidden="true"
      onDragStart={(ev) => {
        ev.dataTransfer.effectAllowed = "move";
        // Firefox starts a drag only when it carries data. Not plain text, or a drop could type it into a box.
        ev.dataTransfer.setData("application/x-writ-point", id);
        const row = ev.currentTarget.closest("li")!;
        ev.dataTransfer.setDragImage(row, 10, row.offsetHeight / 2);
        onStart();
      }}
      onDragEnd={onEnd}>⋮⋮</span>
  );
}
