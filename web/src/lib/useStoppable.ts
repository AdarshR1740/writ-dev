import { useCallback, useEffect, useRef, useState } from "react";
import { StoppedError } from "./supabase";

/**
 * Lets the writer stop a long action. Call `begin()` when the action starts and pass its `signal` to each `callFunction`.
 * `stop()` ends the wait. In the catch block, `handleStop(err, message)` shows the stop notice when the error is a stop and
 * returns true; any other error returns false.
 *
 * Stopping ends the wait on screen only. The server may still finish and save its result, so the message should say how to check.
 */
export function useStoppable() {
  const ctl = useRef<AbortController | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Leaving the page ends the wait.
  useEffect(() => () => ctl.current?.abort(), []);

  const begin = useCallback((): AbortSignal => {
    const c = new AbortController();
    ctl.current = c;
    setNotice(null);
    return c.signal;
  }, []);
  const stop = useCallback(() => ctl.current?.abort(), []);
  const handleStop = useCallback((err: unknown, message: string): boolean => {
    if (!(err instanceof StoppedError)) return false;
    setNotice(message);
    return true;
  }, []);
  /** Shows a stop notice you built yourself, for example one that counts what finished. */
  const showNotice = useCallback((message: string) => setNotice(message), []);
  return { begin, stop, handleStop, showNotice, notice };
}
