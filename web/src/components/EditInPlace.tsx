import { useEffect, useRef, useState, type ReactNode } from "react";
import { errorMessage } from "../lib/supabase";
import { ErrorText } from "./ui";

/**
 * A value in the page header that turns into a text box. Enter, or leaving the box, saves it. Escape puts the old value back.
 * `children` gets the function that opens the box. `onSave` may throw: the box then stays open with the text and the reason.
 */
export function EditInPlace({ value, label, maxLength, placeholder, required = false, className, onSave, children }: {
  value: string;
  label: string;
  maxLength: number;
  placeholder?: string;
  /** An empty value is not saved: the old one comes back. */
  required?: boolean;
  className?: string;
  onSave: (value: string) => Promise<void>;
  children: (edit: () => void) => ReactNode;
}) {
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  // Set once the box is being saved or closed: taking the box away also makes it lose the focus, which must not save again.
  const done = useRef(false);
  // The keyboard goes back to the button. After a click elsewhere the focus stays where the writer put it.
  const refocus = useRef(false);
  // The box is as tall as the text it replaces. If the page moved when the box closes, a click on something below would miss it.
  const [height, setHeight] = useState<number>();
  const editing = text !== null;

  useEffect(() => {
    if (editing) {
      const input = box.current?.querySelector("input");
      input?.focus();
      input?.select();
    } else if (refocus.current) { refocus.current = false; box.current?.querySelector("button")?.focus(); }
  }, [editing]);

  function close(byKey: boolean) {
    done.current = true;
    // The writer may have gone on to something else while this was saving.
    refocus.current = byKey && (box.current?.contains(document.activeElement) ?? false);
    setError(null);
    setText(null);
  }
  async function save(byKey: boolean) {
    if (done.current || text === null) return;
    const next = text.trim();
    if (next === value.trim() || (required && !next)) return close(byKey);
    done.current = true;
    setBusy(true);
    setError(null);
    try {
      await onSave(next);
      close(byKey);
    } catch (e) {
      done.current = false;
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={box} style={editing ? { minHeight: height } : undefined} className={`edit-in-place${className ? ` ${className}` : ""}`}>
      {editing ? (
        <>
          <input type="text" value={text} aria-label={label} maxLength={maxLength} placeholder={placeholder} readOnly={busy}
            onChange={(e) => setText(e.target.value)} onBlur={() => void save(false)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Enter") { e.preventDefault(); void save(true); }
              if (e.key === "Escape" && !busy) close(true);
            }} />
          {busy && <span className="small muted" role="status">Saving…</span>}
          <ErrorText>{error}</ErrorText>
        </>
      ) : children(() => { done.current = false; setHeight(box.current?.offsetHeight); setText(value); })}
    </div>
  );
}
