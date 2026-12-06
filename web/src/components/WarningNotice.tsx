import { useEffect, useState } from "react";
import { errorMessage, PROMPTS_WARNING, serverWarnings, WARNINGS_EVENT, type ServerWarning } from "../lib/supabase";

/**
 * A step can work and still leave something undone on the server: a history entry or a usage line that could not be saved, or
 * custom prompts that could not be loaded. The server sends these as `warnings`; this shows them until the writer closes them.
 * A warning that can be fixed by running the step again has a "Run again" button: it repeats the step with the same input and
 * reloads the page so the new, saved result shows. Mounted once for the whole app.
 */
export function WarningNotice() {
  const [shown, setShown] = useState<ServerWarning[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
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
  const retryable = shown.find((w) => w.retry);
  const runAgain = async () => {
    if (!retryable?.retry) return;
    setBusy(true);
    setFailed("");
    try {
      const result = await retryable.retry();
      // The same fault again: the step ran with the built-in prompts once more, so reloading would show nothing new.
      if (serverWarnings(result).some((w) => w.code === PROMPTS_WARNING)) {
        setFailed("Your prompts still could not be loaded. Wait a moment and try again.");
        setBusy(false);
        return;
      }
      // Some other warning came back (it is shown above): reloading would hide it, so leave the page as it is.
      if (serverWarnings(result).length) {
        setFailed("The step ran again, and there is a new notice above. Reload the page to see the result.");
        setBusy(false);
        return;
      }
      // The step saved its new result on the server; a reload shows it. Anything on screen that was not saved is replaced.
      window.location.reload();
    } catch (err) {
      setFailed(errorMessage(err));
      setBusy(false);
    }
  };
  return (
    <div role="status" aria-live="polite" style={{ position: "fixed", left: 16, right: 16, bottom: 16, zIndex: 50, maxWidth: 560, margin: "0 auto" }}>
      <div className="notice">
        <div style={{ flex: 1 }}>
          <strong>That step worked, but:</strong>
          <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
            {shown.map((w) => <li key={`${w.code}:${w.message}`}>{w.message}</li>)}
          </ul>
          {retryable && <p className="muted" style={{ margin: "6px 0 0" }}>Run again does the step a second time, which uses the AI again, then reloads the page. Anything on this screen that you have not saved is lost.</p>}
          {failed && <p style={{ margin: "6px 0 0" }}>{failed}</p>}
        </div>
        {retryable && <button type="button" className="btn" disabled={busy} aria-busy={busy} onClick={() => void runAgain()}>{busy ? "Running…" : "Run again"}</button>}
        <button type="button" className="btn" onClick={() => setShown([])}>Dismiss</button>
      </div>
    </div>
  );
}
