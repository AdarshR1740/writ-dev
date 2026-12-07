const KEY = "writ:chunk-reload";
/** A second failure within this time is not retried, so a real outage cannot cause a reload loop. */
const WINDOW_MS = 60_000;

/**
 * Handles a screen file that fails to load, for example a tab left open across a deploy: the page still points at file
 * names that the new release no longer has. A reload fetches the new page. Returns true when it reloaded.
 */
export function reloadOnceForNewVersion(
  store: Pick<Storage, "getItem" | "setItem">,
  reload: () => void,
  now = Date.now(),
): boolean {
  const last = Number(store.getItem(KEY));
  if (Number.isFinite(last) && last > 0 && now - last < WINDOW_MS) return false;
  store.setItem(KEY, String(now));
  reload();
  return true;
}

/** Listens for Vite's `vite:preloadError`, which fires when a lazy screen cannot be fetched. */
export function installChunkReload(target: Window = window): void {
  target.addEventListener("vite:preloadError", (event) => {
    let reloaded = false;
    try {
      reloaded = reloadOnceForNewVersion(target.sessionStorage, () => target.location.reload());
    } catch {
      // Storage blocked: do not risk a loop. Let the error show.
    }
    // Hide the error only when the reload is on its way; otherwise it stays visible, as it would have.
    if (reloaded) event.preventDefault();
  });
}
