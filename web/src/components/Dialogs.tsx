import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Modal } from "./ui";

export type ConfirmOptions = {
  /** Dialog title, for example "Delete this card?". */
  title: string;
  /** What happens, in one or two sentences. */
  message?: string;
  /** Label of the action button. Default "Continue". */
  confirmLabel?: string;
  /** Style the action button as dangerous. */
  danger?: boolean;
  /** Only the action button: a message to read, with nothing to choose. */
  noCancel?: boolean;
};

type Dialogs = {
  /** Resolves true when the writer confirms, false on Cancel, Esc or a click outside. */
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  /** Shows text the writer can select and copy by hand (where the clipboard is blocked). */
  showText: (title: string, text: string) => void;
};

const Ctx = createContext<Dialogs | null>(null);

export function useDialogs(): Dialogs {
  const value = useContext(Ctx);
  if (!value) throw new Error("useDialogs needs <DialogProvider>");
  return value;
}

type Open = { kind: "confirm"; options: ConfirmOptions } | { kind: "text"; title: string; text: string };

/** The app's own confirm and copy dialogs, in place of window.confirm and window.prompt. */
export function DialogProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<Open | null>(null);
  // The waiting confirm, kept in a ref that changes at once (not at the next render), so none is ever left waiting.
  const pending = useRef<((ok: boolean) => void) | null>(null);
  const settle = useCallback((ok: boolean) => {
    const resolve = pending.current;
    pending.current = null;
    resolve?.(ok);
  }, []);
  useEffect(() => () => settle(false), [settle]);

  const confirm = useCallback((options: ConfirmOptions) => new Promise<boolean>((resolve) => {
    settle(false); // a second dialog cancels the first
    pending.current = resolve;
    setOpen({ kind: "confirm", options });
  }), [settle]);
  const showText = useCallback((title: string, text: string) => {
    settle(false);
    setOpen({ kind: "text", title, text });
  }, [settle]);
  const value = useMemo(() => ({ confirm, showText }), [confirm, showText]);

  const answer = (ok: boolean) => {
    settle(ok);
    setOpen(null);
  };

  return (
    <Ctx.Provider value={value}>
      {children}
      {open?.kind === "confirm" && (
        <Modal title={open.options.title} onClose={() => answer(false)}>
          <div className="stack" style={{ gap: 14 }}>
            {open.options.message && <p>{open.options.message}</p>}
            <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
              {!open.options.noCancel && <button type="button" className="btn" onClick={() => answer(false)} autoFocus>Cancel</button>}
              <button type="button" autoFocus={open.options.noCancel} className={`btn${open.options.danger ? " btn-danger" : " btn-primary"}`} onClick={() => answer(true)}>
                {open.options.confirmLabel ?? "Continue"}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {open?.kind === "text" && (
        <Modal title={open.title} onClose={() => setOpen(null)}>
          <div className="stack" style={{ gap: 14 }}>
            <p className="small muted">Your browser blocked the clipboard. Select the text and copy it yourself.</p>
            <textarea readOnly rows={8} defaultValue={open.text} onFocus={(e) => e.currentTarget.select()} aria-label={open.title} />
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button type="button" className="btn" onClick={() => setOpen(null)}>Close</button>
            </div>
          </div>
        </Modal>
      )}
    </Ctx.Provider>
  );
}
