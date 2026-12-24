import { useEffect, useRef, type ReactNode } from "react";
import { type Contract } from "../../lib/types";
import { type Draft } from "../../lib/outlineRows";
import { GrowTextarea } from "../GrowTextarea";
import { MoreMenu, type MenuItem } from "../MoreMenu";

export type RowField = "heading" | "purpose";

/** One line of the outline: a section, or a sub-heading under it. It reads as text, and opens in place to edit. */
export function OutlineRow({ row, number, open, fixed, saved, points, menu, grip, drag, onOpen, onClose, onChange }: {
  row: Draft;
  /** The section's number. A sub-heading has none. */
  number: number | undefined;
  /** The field to put the cursor in when the row is open, or null when it is closed. */
  open: RowField | null;
  /** Read-only: the outline is confirmed, someone else has it, or the AI is working. */
  fixed: boolean;
  /** The section is in the database already. */
  saved: boolean;
  /** The points of the scope. */
  points: Contract["expectations"];
  menu: MenuItem[];
  grip: ReactNode;
  drag: { className?: string; onDragOver: (e: React.DragEvent<HTMLLIElement>) => void };
  onOpen: (field: RowField) => void;
  onClose: () => void;
  onChange: (patch: Partial<Draft>) => void;
}) {
  const li = useRef<HTMLLIElement>(null);
  const sub = row.level === 3;
  const name = sub ? "Sub-heading" : `Section ${number}`;
  const linked = points.filter((p) => row.expectation_ids.includes(p.id));
  const free = points.filter((p) => !row.expectation_ids.includes(p.id));
  // Escape gives the focus back to the row, so the keyboard goes on from there.
  const back = useRef(false);

  useEffect(() => {
    if (open) {
      const el = li.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>(open === "purpose" ? "textarea" : "input");
      el?.focus();
      el?.setSelectionRange(el.value.length, el.value.length);
    } else if (back.current) {
      back.current = false;
      li.current?.querySelector<HTMLElement>(".outline-text")?.focus();
    }
  }, [open]);

  // Adding or removing a point can take away the button that had the focus. It stays in the row, so that Escape still works.
  useEffect(() => {
    if (open && document.activeElement === document.body) li.current?.querySelector("input")?.focus();
  }, [row.expectation_ids]);

  // A click outside closes the row. The click still does what it was for: this runs before it, and moves nothing until it is over.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    let startedInside = false;
    const inside = (e: Event) => Boolean(li.current?.contains(e.target as Node));
    const down = (e: Event) => { startedInside = inside(e); };
    // Text selected with the mouse can end outside the row: that is not a click outside.
    const click = (e: Event) => { if (!inside(e) && !startedInside) close.current(); startedInside = false; };
    document.addEventListener("mousedown", down, true);
    document.addEventListener("click", click, true);
    return () => {
      document.removeEventListener("mousedown", down, true);
      document.removeEventListener("click", click, true);
    };
  }, [open !== null]);

  const text = (
    <>
      <span className="outline-heading" data-field="heading">{row.heading.trim() || <span className="faint">{sub ? "Sub-heading" : "Section"} with no heading</span>}</span>
      <span className="outline-direction" data-field="purpose">{row.purpose.trim() || <span className="faint">{fixed ? "No direction" : "Add a line of direction"}</span>}</span>
    </>
  );

  return (
    <li ref={li} {...drag} className={["outline-row", sub && "sub", open && "open", drag.className].filter(Boolean).join(" ")}
      onKeyDown={(e) => { if (open && e.key === "Escape" && !e.nativeEvent.isComposing) { back.current = true; onClose(); } }}>
      {grip}
      {!sub && <span className="outline-n" aria-hidden="true">{number}</span>}
      <div className="outline-main">
        {open ? (
          <>
            <input type="text" className="outline-heading" value={row.heading} aria-label={`${name} heading`} placeholder={sub ? "Sub-heading" : "Heading"}
              aria-invalid={(saved && !row.heading.trim()) || undefined} onChange={(e) => onChange({ heading: e.target.value })} />
            {saved && !row.heading.trim() && <span className="small error">Nothing is saved while the heading is empty. Close the row to put the last one back.</span>}
            <GrowTextarea className="outline-direction" value={row.purpose} aria-label={`${name} direction`}
              placeholder={sub ? "What this part does for the reader" : "What this section does for the reader"}
              onChange={(e) => onChange({ purpose: e.target.value.replace(/\n+/g, " ") })} />
          </>
        ) : fixed ? <div className="outline-text">{text}</div> : (
          <button type="button" className="outline-text"
            onClick={(e) => onOpen((e.target as HTMLElement).closest<HTMLElement>("[data-field]")?.dataset.field === "purpose" ? "purpose" : "heading")}>
            <span className="sr-only">Edit {name.toLowerCase()}: </span>{text}
          </button>
        )}
        {/* A sub-heading owes no points: its section does. */}
        {!sub && points.length > 0 && (
          <div className="outline-covers">
            {linked.length > 0 && <span>Covers</span>}
            {linked.length === 0 && <span>No point linked</span>}
            {linked.map((p) => (
              <span key={p.id} className="outline-point" title={open ? undefined : p.text}>{p.text}
                {open && <button type="button" aria-label={`Remove the point "${p.text}" from this section`} title="Remove from this section"
                  onClick={() => onChange({ expectation_ids: row.expectation_ids.filter((id) => id !== p.id) })}>×</button>}
              </span>
            ))}
            {open && free.length > 0 && (
              <MoreMenu trigger="+ Add a point" align="left" items={free.map((p) => ({ label: p.text, onSelect: () => onChange({ expectation_ids: [...row.expectation_ids, p.id] }) }))} />
            )}
          </div>
        )}
      </div>
      {!fixed && <MoreMenu label={`Actions for ${sub ? `the sub-heading "${row.heading.trim() || "with no name"}"` : `section ${number}`}`} items={menu} />}
    </li>
  );
}
