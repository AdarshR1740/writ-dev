import { useMemo, useState } from "react";
import { errorMessage, supabase } from "../../lib/supabase";
import { must } from "../../lib/useLoad";
import { markIgnored, withIgnores, type IgnoreChange } from "../../lib/checkFlags";
import { type useEditLock } from "../../lib/locks";
import { type Section } from "../../lib/types";
import { SECTION_LOCKED } from "./useSectionText";

const RAN_AGAIN = "This check ran again. Here are the new results.";

/**
 * "Ignore" and "Show again" on the flags of a check. The flag changes on screen at once, and then in the database. There, only
 * the flags in question change, so what someone else ignored in the meantime stays.
 */
export function useIgnores({ section: loaded, lock, inTurn, onChanged }: {
  section: Section;
  lock: ReturnType<typeof useEditLock>;
  /** Waits for its turn among the saves of this section. */
  inTurn: <T>(run: () => Promise<T>) => Promise<T>;
  /** Loads the section again. */
  onChanged: () => Promise<unknown>;
}) {
  const [changes, setChanges] = useState<IgnoreChange[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const section = useMemo(() => withIgnores(loaded, changes), [loaded, changes]);

  const clear = () => { setProblem(null); setNote(null); };

  /** `index` is the flag's place in the result, or null for all of them. */
  async function ignore(check: IgnoreChange["check"], index: number | null, ignored: boolean) {
    const ranAt = loaded[check]?.checked_at;
    if (!ranAt) return;
    const change: IgnoreChange = { check, ranAt, index, ignored };
    const undo = () => setChanges((all) => all.filter((c) => c !== change));
    setChanges((all) => [...all, change]);
    clear();
    try {
      const saved = await inTurn(async () => {
        if (!(await lock.ensure())) throw new Error(SECTION_LOCKED);
        const now = must<Pick<Section, "fact_check" | "prose_check">>(await supabase.from("piece_sections").select("fact_check, prose_check").eq("id", loaded.id).single())[check];
        if (now?.checked_at !== ranAt) return false;
        // The check can still run again between the read and this write, so the write asks for the same run.
        const rows = must<unknown[]>(await supabase.from("piece_sections").update({ [check]: markIgnored(now, change) }).eq("id", loaded.id).eq(`${check}->>checked_at`, ranAt).select("id"));
        return rows.length > 0;
      });
      // A saved change stays in the list too: the page may still show, or load, the section as it was before it.
      await onChanged();
      if (!saved) { undo(); setNote(RAN_AGAIN); }
    } catch (e) {
      undo();
      setProblem(errorMessage(e));
    }
  }

  return { section, ignore, problem, note, clear };
}
