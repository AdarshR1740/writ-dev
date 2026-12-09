import { useEffect, useState } from "react";
import { errorMessage, PROMPTS_WARNING, serverWarnings, WARNINGS_EVENT, type ServerWarning } from "../lib/supabase";

/**
 * A step can work and still leave something undone on the server: a history entry or a usage line that could not be saved, or
 * custom prompts that could not be loaded. The server sends these as `warnings`; this shows them until the writer closes them.
 * A warning that can be fixed by running the step again has its own "Run again" button: it repeats that step with the same input
 * and reloads the page so the new, saved result shows. Mounted once for the whole app.
 */
const keyOf = (w: ServerWarning) => `${w.code}:${w.step ?? ""}:${w.message}`;

export function WarningNotice() {
  const [shown, setShown] = useState<ServerWarning[]>([]);
  const [busy, setBusy] = useState("");
  const [failed, setFailed] = useState<Record<string, string>>({});
  useEffect(() => {
    const on = (e: Event) => {
      const added = (e as CustomEvent<ServerWarning[]>).detail;
      // The same warning from the same step twice (the same fault on two calls) is shown once.
      setShown((now) => [...now, ...added.filter((w) => !now.some((x) => keyOf(x) === keyOf(w)))].slice(-5));
    };
    window.addEventListener(WARNINGS_EVENT, on);
    return () => window.removeEventListener(WARNINGS_EVENT, on);
  }, []);
  if (!shown.length) return null;
  const anyRetry = shown.some((w) => w.retry);
  const runAgain = async (w: ServerWarning) => {
    if (!w.retry || busy) return;
    const key = keyOf(w);
    setBusy(key);
    setFailed((now) => ({ ...now, [key]: "" }));
    const stop = (text: string) => { setFailed((now) => ({ ...now, [key]: text })); setBusy(""); };
    try {
      const result = await w.retry();
      const again = serverWarnings(result);
      // The same fault again: the step ran with the built-in prompts once more, so reloading would show nothing new.
      if (again.some((x) => x.code === PROMPTS_WARNING)) return stop("Your prompts still could not be loaded. Wait a moment and try again.");
      // Some other warning came back (it is shown above): reloading would hide it, so leave the page as it is.
      if (again.length) return stop("The step ran again, and there is a new notice above. Reload the page to see the result.");
      // The step saved its new result on the server; a reload shows it. Anything on screen that was not saved is replaced.
      window.location.reload();
    } catch (err) {
      stop(errorMessage(err));
    }
  };
  return (
    <div role="status" aria-live="polite" style={{ position: "fixed", left: 16, right: 16, bottom: 16, zIndex: 50, maxWidth: 560, margin: "0 auto" }}>
      <div className="notice">
        <div style={{ flex: 1 }}>
          <strong>That step worked, but:</strong>
          <ul style={{ margin: "4px 0 0", paddingLeft: 18, listStyle: "none" }}>
            {shown.map((w) => {
              const key = keyOf(w);
              return (
                <li key={key} style={{ display: "flex", gap: 8, alignItems: "baseline", marginTop: 4 }}>
                  <span style={{ flex: 1 }}>
                    {w.step ? <span className="muted">{w.step}: </span> : null}{w.message}
                    {failed[key] && <span style={{ display: "block" }}>{failed[key]}</span>}
                  </span>
                  {w.retry && <button type="button" className="btn" disabled={Boolean(busy)} aria-busy={busy === key} title="Runs this step again with your prompts. It uses the AI model again, so it is billed again." onClick={() => void runAgain(w)}>{busy === key ? "Running…" : "Run again"}</button>}
                </li>
              );
            })}
          </ul>
          {anyRetry && <p className="muted" style={{ margin: "6px 0 0" }}>Run again does that step a second time, which uses the AI again, then reloads the page. Anything on this screen that you have not saved is lost.</p>}
        </div>
        <button type="button" className="btn" onClick={() => setShown([])}>Dismiss</button>
      </div>
    </div>
  );
}
