import { useEffect, useRef, useState } from "react";
import { callFunction, CallError, errorMessage, StoppedError } from "../../lib/supabase";
import { type CheckName, type GrammarFix } from "../../lib/checkFlags";
import { useStoppable } from "../../lib/useStoppable";

const STOPPED = "Stopped. Finished checks are kept. If the check that was running had already finished, its result shows after a reload.";

/** After these, the next check would fail in the same way: the month's budget is used up, or someone else has the section. */
const endsRun = (e: unknown) => (e instanceof CallError && e.code === "edit_locked") || /AI budget of .+ is used up/.test(errorMessage(e));

const NOT_LOADED = "The check finished, but its result could not be loaded. Reload the page to see it.";

/** Runs the checks of one section, one after another. Leaving the section ends the run. */
export function useChecks({ sectionId, written, save, onChanged }: {
  sectionId: string;
  written: boolean;
  /** Saves the text on screen, once: a check reads the saved text. It does not wait for the writer to stop typing. */
  save: () => Promise<void>;
  /** Loads the section with its new result, and says whether that worked. */
  onChanged: () => Promise<boolean>;
}) {
  const [run, setRun] = useState<{ name: CheckName; at: number; total: number; all: boolean } | null>(null);
  const [failed, setFailed] = useState<Partial<Record<CheckName, string>>>({});
  const [error, setError] = useState<string | null>(null);
  // The suggestions of the grammar check. They are not stored, so they last as long as the section is open.
  const [fixes, setFixes] = useState<GrammarFix[] | null>(null);
  const { begin, stop, showNotice, notice } = useStoppable();
  const busy = useRef(false);
  const latest = useRef({ written, save, onChanged });
  latest.current = { written, save, onChanged };
  useEffect(() => { if (written) stop(); }, [written, stop]);

  async function start(names: CheckName[], all = false) {
    if (busy.current || names.length === 0) return;
    busy.current = true;
    const signal = begin();
    setError(null);
    try {
      for (const [i, name] of names.entries()) {
        if (signal.aborted) throw new StoppedError();
        let loaded = true;
        setRun({ name, at: i + 1, total: names.length, all });
        await latest.current.save();
        try {
          const result = await callFunction<{ suggestions?: GrammarFix[] }>("ai", { task: `${name}_check`, section_id: sectionId }, { signal });
          loaded = await latest.current.onChanged();
          if (name === "grammar") setFixes(result.suggestions ?? []);
          setFailed((before) => { const others = { ...before }; delete others[name]; return others; });
        } catch (e) {
          if (e instanceof StoppedError || endsRun(e)) throw e;
          setFailed((before) => ({ ...before, [name]: errorMessage(e) }));
        }
        if (!loaded) throw new Error(NOT_LOADED);
      }
    } catch (e) {
      if (!(e instanceof StoppedError)) setError(errorMessage(e));
      else if (!latest.current.written) showNotice(STOPPED);
    } finally {
      busy.current = false;
      setRun(null);
    }
  }

  return { run, failed, error, notice, fixes, setFixes, start, stop };
}
