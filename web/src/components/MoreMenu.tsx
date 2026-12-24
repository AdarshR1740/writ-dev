import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export interface MenuItem {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  /** Why it is off, as a tooltip. */
  title?: string;
  danger?: boolean;
  /** The menu stays open after a click, so the item can say what it did ("Copied"). */
  keepOpen?: boolean;
}

/** A button that opens a small menu. The arrow keys move through it, and Escape closes only the menu. */
export function MoreMenu({ label, trigger = "⋯", items, disabled, align = "right", className = "btn btn-quiet btn-small" }: {
  /** What the button is for, read by screen readers. Leave it out when `trigger` says it in words. */
  label?: string;
  trigger?: ReactNode;
  items: MenuItem[];
  disabled?: boolean;
  align?: "left" | "right";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const choices = () => [...(list.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];

  useEffect(() => {
    if (!open) return;
    choices()[0]?.focus({ preventScroll: true });
    list.current?.scrollIntoView?.({ block: "nearest" });
  }, [open]);

  const close = () => { setOpen(false); button.current?.focus(); };
  function onKeyDown(e: KeyboardEvent) {
    if (!open) return;
    if (e.key === "Escape") { e.stopPropagation(); close(); return; }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const all = choices();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    all[(at + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus();
  }

  return (
    <span className="more-menu" onKeyDown={onKeyDown} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false); }}>
      <button ref={button} type="button" className={className} disabled={disabled} aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label}
        onMouseDown={(e) => { if (open) e.preventDefault(); }} onClick={() => setOpen((o) => !o)}>{trigger}</button>
      {open && (
        <div ref={list} className={`more-menu-list${align === "left" ? " left" : ""}`} role="menu" onMouseDown={(e) => e.preventDefault()}>
          {items.map((item, i) => (
            <button key={i} type="button" role="menuitem" className={`btn btn-quiet btn-small${item.danger ? " btn-danger" : ""}`} disabled={item.disabled} title={item.title}
              onClick={() => { if (!item.keepOpen) close(); item.onSelect(); }}>{item.label}</button>
          ))}
        </div>
      )}
    </span>
  );
}
