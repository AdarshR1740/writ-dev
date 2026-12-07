import { type Block } from "../../lib/types";
import { BlockTypePicker } from "../BlockTypePicker";

/** Edits one section's planned blocks: what kind of block, and what goes in it. */
export function StructureEditor({ blocks, disabled, onChange }: { blocks: Block[]; disabled: boolean; onChange: (b: Block[]) => void }) {
  const set = (i: number, patch: Partial<Block>) => onChange(blocks.map((b, j) => (j === i ? { ...b, ...patch } : b)));
  const move = (i: number, d: -1 | 1) => {
    const list = [...blocks];
    [list[i], list[i + d]] = [list[i + d], list[i]];
    onChange(list);
  };
  return (
    <div className="stack" style={{ gap: 6 }}>
      {blocks.length === 0 && <p className="small muted">No structure planned. Without one, the section tends to come out as a single paragraph.</p>}
      <ol className="structure-list">
        {blocks.map((b, i) => (
          <li key={i}>
            <BlockTypePicker value={b.type} disabled={disabled} onChange={(type) => set(i, { type })} label={`Block ${i + 1} type`} />
            {!disabled && (
              <span className="row block-controls" style={{ gap: 2 }}>
                <button type="button" className="btn btn-quiet btn-small" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move block up">↑</button>
                <button type="button" className="btn btn-quiet btn-small" disabled={i === blocks.length - 1} onClick={() => move(i, 1)} aria-label="Move block down">↓</button>
                <button type="button" className="btn btn-quiet btn-small btn-danger" onClick={() => onChange(blocks.filter((_, j) => j !== i))} aria-label="Remove block">✕</button>
              </span>
            )}
            {/* The note gets the full width of the box on its own line, and grows with its text, so none of it is cut off. */}
            <textarea className="block-note" value={b.note} disabled={disabled} rows={Math.max(1, b.note.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 95)), 0))}
              onChange={(e) => set(i, { note: e.target.value })} placeholder="What goes in this block" aria-label={`Block ${i + 1} note`} />
          </li>
        ))}
      </ol>
      {!disabled && <div><button type="button" className="btn btn-small" onClick={() => onChange([...blocks, { type: "paragraph", note: "" }])}>Add block</button></div>}
    </div>
  );
}
