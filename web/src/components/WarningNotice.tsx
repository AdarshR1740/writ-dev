import { useEffect, useState } from "react";
import { WARNINGS_EVENT, type ServerWarning } from "../lib/supabase";

/**
 * A step can work and still leave something undone on the server: a history entry or a usage line that could not be saved, or
 * custom prompts that could not be loaded. The server sends these as `warnings`; this shows them until the writer closes them.
 * Mounted once for the whole app.
 */
export function WarningNotice() {
  const [shown, setShown] = useState<ServerWarning[]>([]);
  useEffect(() => {
    const on = (e: Event) => {
      const added = (e as CustomEvent<ServerWarning[]>).detail;
      // The same warning twice in a row (the same fault on two calls) is shown once.
      setShown((now) => [...now, ...added.filter((w) => !now.some((x) => x.code === w.code && x.message === w.message))].slice(-5));
    };
    window.addEventListener(WARNINGS_EVENT, on);
    return () => window.removeEventListener(WARNINGS_EVENT, on);
  }, []);
  if (!shown.length) return null;
  return (
    <div role="status" aria-live="polite" style={{ position: "fixed", left: 16, right: 16, bottom: 16, zIndex: 50, maxWidth: 560, margin: "0 auto" }}>
      <div className="notice">
        <div style={{ flex: 1 }}>
          <strong>That step worked, but:</strong>
          <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
            {shown.map((w) => <li key={`${w.code}:${w.message}`}>{w.message}</li>)}
          </ul>
        </div>
        <button type="button" className="btn" onClick={() => setShown([])}>Dismiss</button>
      </div>
    </div>
  );
}
