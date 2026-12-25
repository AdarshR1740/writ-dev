import { forwardRef, useEffect, useRef, useState, type ReactNode, type TextareaHTMLAttributes } from "react";
import { callFunction, errorMessage, StoppedError } from "../lib/supabase";
import { cleanPaste } from "../lib/paste";
import { useDialogs } from "./Dialogs";

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <p className="error" role="alert">{children}</p>;
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return <p className="muted" aria-live="polite">{label}</p>;
}

/** The end of a paged list (see usePaged): a "Load more" button, or a note when the list is cut off at its limit. */
export function LoadMore({ paged, count, what }: {
  paged: { hasMore: boolean; busy: boolean; capped: boolean; loadMore: () => Promise<unknown> };
  /** How many rows are on screen now. */
  count: number;
  /** What the rows are, in the plural ("pieces"). */
  what: string;
}) {
  if (paged.capped) return <p className="small muted">Showing the newest {count.toLocaleString()} {what}. Older ones are not listed.</p>;
  if (!paged.hasMore) return null;
  return (
    <div className="row" style={{ alignItems: "center", justifyContent: "center", gap: 12, padding: "12px 0" }}>
      <button type="button" className="btn" disabled={paged.busy} aria-busy={paged.busy} onClick={() => void paged.loadMore()}>{paged.busy ? "Loading…" : "Load more"}</button>
      <span className="small muted">Showing the newest {count} {what}.</span>
    </div>
  );
}

/** Copies text, and says so for a moment (`copied` is what was copied last). If the browser refuses, the text is shown to copy by hand. */
export function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const { showText } = useDialogs();
  /** `name` tells several copy actions on one screen apart. */
  async function copy(text: string, name = "") {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      showText("Copy this text", text);
      return;
    }
    setCopied(name);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(null), 1600);
  }
  return { copied, copy };
}

export function CopyButton({ text, label = "Copy", disabled = false, title }: { text: string; label?: string; disabled?: boolean; title?: string }) {
  const { copied, copy } = useCopy();
  return (
    <button
      type="button"
      className="btn btn-small"
      disabled={disabled}
      title={title}
      onClick={() => void copy(text)}
    >
      {copied !== null ? "Copied" : label}
    </button>
  );
}

/** The number of a source, "[2]". A click shows that source. */
export function SourceRef({ n, onClick }: { n: number; onClick: () => void }) {
  return <button type="button" className="source-ref" aria-label={`Source ${n}`} onClick={onClick}>[{n}]</button>;
}

/** Open modals, oldest first. Escape closes only the newest. */
const openModals: object[] = [];

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // What had focus before the dialog opened (usually the button that opened it), to give focus back on close. Read during the
  // first render: a control with autoFocus takes focus when React commits, before any effect runs.
  const [opener] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));
  useEffect(() => {
    const me = {};
    openModals.push(me);
    const onKey = (e: KeyboardEvent) => {
      if (openModals[openModals.length - 1] !== me) return;
      if (e.key === "Escape") { onCloseRef.current(); return; }
      if (e.key !== "Tab" || !ref.current) return;
      // Keep Tab inside the dialog: from the last control go to the first, and back.
      const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (items.length === 0) { e.preventDefault(); return; }
      const first = items[0], last = items[items.length - 1];
      const inside = ref.current.contains(document.activeElement);
      if (e.shiftKey && (!inside || document.activeElement === first)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (!inside || document.activeElement === last)) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    // Focus once, on open. A control that asks for focus itself (autoFocus) keeps it.
    if (!ref.current?.contains(document.activeElement)) ref.current?.querySelector<HTMLElement>("input, textarea, select, button")?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      openModals.splice(openModals.indexOf(me), 1);
      if (opener?.isConnected) opener.focus();
    };
  }, [opener]);
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="row">
          <h2>{title}</h2>
          <span className="spacer" />
          <button type="button" className="btn btn-quiet btn-icon" onClick={onClose} aria-label="Close" title="Close (Esc)">×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * A "Clear" button that asks first. Nothing is cleared until the writer confirms in the dialog. `onConfirm` may throw: the
 * message is shown in the dialog and it stays open. `disabledReason` greys the button and shows why as its tooltip.
 */
export function ClearButton({ what, consequence, onConfirm, disabledReason, label = "Clear", small = true, verb = "Clear", busyText = "Clearing…", open: controlledOpen, onOpenChange, hideButton = false }: {
  /** The action word in the dialog ("Clear" by default, "Delete" for removing something). */
  verb?: string;
  busyText?: string;
  /** Open the dialog from outside (for example from a menu item); pair with `hideButton`. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Render only the dialog, not the button. */
  hideButton?: boolean;
  /** What is cleared, in a few words: "the scope", "the outline". */
  what: string;
  /** What the writer loses and what stays, one or two sentences. */
  consequence: string;
  onConfirm: () => Promise<void>;
  /** Why it can't be used right now (the button is disabled and shows this as a tooltip). */
  disabledReason?: string | null;
  label?: string;
  small?: boolean;
}) {
  const [innerOpen, setInnerOpen] = useState(false);
  const open = controlledOpen ?? innerOpen;
  const setOpen = (v: boolean) => { setInnerOpen(v); onOpenChange?.(v); };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => { if (!busy) { setOpen(false); setError(null); } };
  return (
    <>
      {!hideButton && <button type="button" className={`btn${small ? " btn-small" : ""} btn-quiet btn-danger`} disabled={Boolean(disabledReason)}
        title={disabledReason ?? undefined} onClick={() => setOpen(true)}>{label}</button>}
      {open && (
        <Modal title={`${verb} ${what}?`} onClose={close}>
          <div className="stack" style={{ gap: 14 }}>
            <p>{consequence}</p>
            <p className="small muted">This can't be undone.</p>
            <ErrorText>{error}</ErrorText>
            <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className="btn" disabled={busy} onClick={close} autoFocus>Cancel</button>
              <button type="button" className="btn btn-danger" disabled={busy} onClick={async () => {
                setBusy(true);
                setError(null);
                try {
                  await onConfirm();
                  setOpen(false);
                } catch (e) {
                  setError(errorMessage(e));
                } finally {
                  setBusy(false);
                }
              }}>{busy ? busyText : `${verb} ${what}`}</button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

export function Tabs<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <div className="tabs" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          className="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function PromptHelper({ title, prompt, children }: { title: string; prompt: string; children?: ReactNode }) {
  return (
    <details className="helper">
      <summary>{title}</summary>
      <div className="helper-body">
        {children}
        <pre className="prompt">{prompt}</pre>
        <div className="row"><CopyButton text={prompt} label="Copy prompt" /></div>
      </div>
    </details>
  );
}

/**
 * An AI action: one click runs it. Token use and cost are still recorded on the server for every run,
 * and the company's budget limit is enforced there; nothing is asked first.
 */
export function AiAction<T>({
  label,
  payload,
  disabled,
  onDone,
  fn = "ai",
  primary = true,
  reason,
  payloads,
  merge,
  onBusyChange,
  small = false,
  reasonAsTitle = false,
}: {
  label: string;
  payload: Record<string, unknown>;
  /** A smaller button, for toolbars. */
  small?: boolean;
  /** Show the reason as a tooltip on the disabled button instead of as text beside it. */
  reasonAsTitle?: boolean;
  /** Told when the action starts and stops, so the screen can show its own animation while it runs. */
  onBusyChange?: (busy: boolean) => void;
  disabled?: boolean;
  /** Shown beside the button while it's disabled, so it never looks broken. */
  reason?: string;
  onDone: (result: T) => void;
  fn?: string;
  primary?: boolean;
  /** Several calls in one go (for example one per source), run one after another. */
  payloads?: Record<string, unknown>[];
  /** Combines the results of `payloads` into the one result `onDone` receives. */
  merge?: (results: T[]) => T;
}) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stopped, setStopped] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  // Leaving the page ends the wait. The server may still finish.
  useEffect(() => () => abort.current?.abort(), []);
  const batch = payloads && payloads.length > 1 && merge ? payloads : null;

  async function run() {
    const ctl = new AbortController();
    abort.current = ctl;
    let finished = 0;
    setBusy(true);
    onBusyChange?.(true);
    setError(null);
    setStopped(null);
    try {
      let result: T;
      if (batch) {
        const results: T[] = [];
        for (const [i, p] of batch.entries()) {
          setProgress(`${i + 1} of ${batch.length}`);
          results.push(await callFunction<T>(fn, p, { signal: ctl.signal }));
          finished++;
        }
        result = merge!(results);
      } else {
        result = await callFunction<T>(fn, payloads?.[0] ?? payload, { signal: ctl.signal });
      }
      onDone(result);
    } catch (err) {
      if (err instanceof StoppedError) {
        // Stopping ends the wait here. The server may still finish and save what it was doing, so say how to check.
        setStopped(batch
          ? `Stopped "${label}" after ${finished} of ${batch.length}. This screen was not updated. The server may have saved the steps it finished: reload the page to check.`
          : `Stopped "${label}". This screen was not updated. If the server had already started, it may still save its result: reload the page to check.`);
      } else {
        setError(errorMessage(err));
      }
    } finally {
      abort.current = null;
      setBusy(false);
      setProgress(null);
      onBusyChange?.(false);
    }
  }

  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row" style={{ gap: 10 }}>
        <button type="button" className={`btn${small ? " btn-small" : ""}${primary ? " btn-primary" : ""}`} onClick={run} disabled={disabled || busy}
          title={disabled && reason && reasonAsTitle ? reason : undefined}>
          {busy ? `Working…${progress ? ` ${progress}` : ""}` : label}
        </button>
        {busy && <button type="button" className={`btn${small ? " btn-small" : ""}`} onClick={() => abort.current?.abort()}>Stop</button>}
        {disabled && reason && !reasonAsTitle && <span className="small muted disabled-reason">{reason}</span>}
      </div>
      <ErrorText>{error}</ErrorText>
      {stopped && <p className="notice small" role="status">{stopped}</p>}
      <span className="sr-only" role="status">{busy ? `Running: ${label}` : ""}</span>
    </div>
  );
}

/** One-line page intro; the longer explanation sits behind "How this works". */
export function Lede({ children, more }: { children: ReactNode; more?: ReactNode }) {
  return (
    <div className="lede">
      <p className="muted">{children}</p>
      {more && (
        <details className="how">
          <summary>How this works</summary>
          <p className="muted small">{more}</p>
        </details>
      )}
    </div>
  );
}

/**
 * A textarea that tidies what is pasted into it (see cleanPaste): extra blank lines are collapsed so a
 * paragraph break is always one clear blank line. Typing is untouched, and undo still works.
 */
export const CleanTextarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function CleanTextarea({ onPaste, ...props }, ref) {
    return (
      <textarea
        {...props}
        ref={ref}
        onPaste={(e) => {
          onPaste?.(e);
          if (e.defaultPrevented || props.readOnly || props.disabled) return;
          const pasted = e.clipboardData.getData("text/plain");
          if (!pasted) return;
          const cleaned = cleanPaste(pasted);
          if (cleaned === pasted) return;
          e.preventDefault();
          const el = e.currentTarget;
          // Insert as typing would, so the browser's undo history and React's onChange both see it.
          el.focus();
          if (!document.execCommand("insertText", false, cleaned)) {
            el.setRangeText(cleaned, el.selectionStart, el.selectionEnd, "end");
            el.dispatchEvent(new Event("input", { bubbles: true }));
          }
        }}
      />
    );
  },
);

/** The Stop button of a running action. Show it only while the action runs. */
export function StopButton({ onClick, small = true }: { onClick: () => void; small?: boolean }) {
  return <button type="button" className={`btn${small ? " btn-small" : ""}`} onClick={onClick}>Stop</button>;
}

/** What a stop left behind. Announced to screen readers. Pass the `notice` of useStoppable. */
export function StopNotice({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <p className="notice small" role="status">{children}</p>;
}
