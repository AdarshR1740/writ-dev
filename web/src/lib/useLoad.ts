import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "./supabase";

/** Load data once per dependency change; reload() refetches, and returns what it loaded (null when that failed). */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);

  const run = useCallback(async (): Promise<T | null> => {
    const id = ++seq.current;
    setLoading(true);
    try {
      const value = await load();
      if (id === seq.current) {
        setData(value);
        setError(null);
      }
      return value;
    } catch (err) {
      if (id === seq.current) setError(errorMessage(err));
      return null;
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }, deps);

  useEffect(() => {
    run();
  }, [run]);

  return { data, error, loading, reload: run, setData };
}

/** Throw Supabase query errors so callers can use plain try/catch. */
export function must<T>(res: { data: unknown; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}
