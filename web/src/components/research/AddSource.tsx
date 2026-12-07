import { useLayoutEffect, useRef, useState } from "react";
import { callFunction, errorMessage, StoppedError } from "../../lib/supabase";
import { useStoppable } from "../../lib/useStoppable";
import { plural } from "../../lib/format";
import { type Piece } from "../../lib/types";
import { AiAction, ErrorText, Tabs, CleanTextarea, StopButton, StopNotice } from "../ui";
import { MAX_LINKS, parseLinks } from "../../lib/links";

export function AddSource({ piece, scope, onAdded }: { piece: Piece; scope: Record<string, string>; onAdded: (n: number) => void }) {
  const [tab, setTab] = useState<"url" | "paste">("url");
  const [urls, setUrls] = useState("");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [fetched, setFetched] = useState<FetchedPage[]>([]);
  const [failed, setFailed] = useState<{ url: string; reason: string }[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const stoppable = useStoppable();
  const [error, setError] = useState<string | null>(null);

  // The links box rewrites its own text (numbering), which clears the browser's undo history,
  // so keep our own. Typing within a second counts as one step.
  const history = useRef({ past: [] as string[], future: [] as string[], last: 0 });
  // Where the cursor goes after the numbering rewrites the text, so editing mid-list doesn't throw it to the end.
  const box = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (caret.current !== null && box.current) box.current.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [urls]);
  const changeUrls = (next: string) => {
    if (next === urls) return;
    const h = history.current;
    if (Date.now() - h.last > 1000) h.past.push(urls);
    h.last = Date.now();
    h.future = [];
    setUrls(next);
  };
  const undoUrls = () => {
    const h = history.current;
    const prev = h.past.pop();
    if (prev === undefined) return;
    h.future.push(urls);
    h.last = 0;
    setUrls(prev);
  };
  const redoUrls = () => {
    const h = history.current;
    const next = h.future.pop();
    if (next === undefined) return;
    h.past.push(urls);
    h.last = 0;
    setUrls(next);
  };

  const links = parseLinks(urls.replace(/^\s*\d+\.\s?/gm, ""));

  // One link per line. Each page is fetched on its own so one blocked site doesn't stop the rest.
  async function fetchPages() {
    setProgress("Fetching…");
    setError(null);
    setFailed([]);
    const got: FetchedPage[] = [];
    const missed: { url: string; reason: string }[] = [];
    const batch = links.slice(0, MAX_LINKS);
    const signal = stoppable.begin();
    for (const [i, url] of batch.entries()) {
      setProgress(`Fetching ${i + 1} of ${batch.length}…`);
      try {
        const r = await callFunction<{ ok: boolean; paste?: boolean; reason?: string; url?: string; title?: string; text?: string; published?: string }>(
          "fetch-url", { company_id: piece.company_id, url }, { signal },
        );
        if (r.ok && r.text) got.push({ url: r.url ?? url, title: r.title ?? "", text: r.text, published: r.published ?? "" });
        else missed.push({ url, reason: r.reason ?? "Couldn't fetch that page." });
      } catch (err) {
        if (err instanceof StoppedError) {
          stoppable.showNotice(`Stopped after ${got.length} of ${batch.length} pages. ${got.length > 0 ? "The pages already fetched are listed below. " : ""}Nothing was added to the research yet.`);
          break;
        }
        missed.push({ url, reason: errorMessage(err) });
      }
    }
    setFetched(got);
    setFailed(missed);
    setProgress(null);
  }

  function reset() {
    stoppable.showNotice("");
    setFetched([]);
    setFailed([]);
    setUrls("");
    setText("");
    setTitle("");
  }

  const pasted = { action: "extract_source", ...scope, origin: "paste", url: title.startsWith("http") ? title : null, title, text };
  const payloads = fetched.map((f) => ({
    action: "extract_source", ...scope, origin: "url", url: f.url, title: f.title, text: f.text, published: f.published,
  }));

  return (
    <div className="stack">
      <Tabs value={tab} onChange={(t) => { setTab(t); setError(null); }} options={[{ value: "url", label: "Links" }, { value: "paste", label: "Paste" }]} />
      <StopNotice>{stoppable.notice}</StopNotice>
      {tab === "url" ? (
        <>
          {fetched.length === 0 && (
            <>
              <CleanTextarea
                rows={4}
                value={urls}
                ref={box}
                onChange={(e) => {
                  caret.current = null;
                  const raw = e.target.value;
                  const next = numberLines(raw);
                  if (next !== raw) caret.current = caretAfterNumbering(raw, next, e.target.selectionStart);
                  changeUrls(next);
                }}
                onKeyDown={(e) => {
                  const mod = e.ctrlKey || e.metaKey;
                  const key = e.key.toLowerCase();
                  if (mod && key === "z" && !e.shiftKey) { e.preventDefault(); undoUrls(); }
                  else if (mod && (key === "y" || (key === "z" && e.shiftKey))) { e.preventDefault(); redoUrls(); }
                  else if (!mod && (key === "backspace" || key === "delete") && e.currentTarget.selectionStart === e.currentTarget.selectionEnd) {
                    // Deleting across a line break takes the number with it, so lines join instead of the number coming back.
                    const pos = e.currentTarget.selectionStart;
                    const prefix = /^\s*\d+\.\s?/;
                    if (key === "backspace") {
                      const lineStart = urls.lastIndexOf("\n", pos - 1) + 1;
                      const len = urls.slice(lineStart).match(prefix)?.[0].length ?? 0;
                      if (lineStart > 0 && pos === lineStart + len) {
                        e.preventDefault();
                        caret.current = lineStart - 1;
                        changeUrls(numberLines(urls.slice(0, lineStart - 1) + urls.slice(lineStart + len)));
                      }
                    } else if (urls[pos] === "\n") {
                      e.preventDefault();
                      const len = urls.slice(pos + 1).match(prefix)?.[0].length ?? 0;
                      caret.current = pos;
                      changeUrls(numberLines(urls.slice(0, pos) + urls.slice(pos + 1 + len)));
                    }
                  }
                }}
                placeholder={"One link per line\nhttps://…\nhttps://…"}
                aria-label="Source links, one per line"
                style={{ minHeight: 90 }}
              />
              <div className="row">
                <button type="button" className="btn" disabled={progress !== null || links.length === 0} onClick={fetchPages}>
                  {progress ?? (links.length > 1 ? `Fetch ${links.length} links` : "Fetch")}
                </button>
                {progress !== null && <StopButton small={false} onClick={stoppable.stop} />}
                {links.length > MAX_LINKS && <span className="small muted">Only the first {MAX_LINKS} are fetched.</span>}
              </div>
            </>
          )}
          {fetched.length > 0 && (
            <ul className="small stack" style={{ gap: 4, paddingLeft: 18 }}>
              {fetched.map((f) => (
                <li key={f.url}><strong>{f.title || f.url}</strong> · {plural(f.text.split(/\s+/).length, "word")}</li>
              ))}
            </ul>
          )}
          {failed.length > 0 && (
            <div className="notice small stack" style={{ gap: 4 }}>
              <span>{plural(failed.length, "link")} couldn't be fetched. Paste their text on the Paste tab instead:</span>
              {failed.map((f) => <span key={f.url} className="muted">{f.url}: {f.reason}</span>)}
            </div>
          )}
        </>
      ) : (
        <>
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title or URL" aria-label="Source title" />
          <CleanTextarea rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the article or report text" aria-label="Source text" style={{ minHeight: 100 }} />
        </>
      )}
      <ErrorText>{error}</ErrorText>
      {tab === "url" && fetched.length > 0 && (
        <div className="row">
          <AiAction<{ added: number }>
            fn="research"
            label={fetched.length > 1 ? `Pull findings from ${fetched.length} sources` : "Pull findings"}
            payload={payloads[0]}
            payloads={payloads}
            merge={(rs) => ({ added: rs.reduce((n, r) => n + r.added, 0) })}
            onDone={(r) => { reset(); onAdded(r.added); }}
          />
          <button type="button" className="btn btn-quiet btn-small" onClick={reset}>Start over</button>
        </div>
      )}
      {tab === "paste" && text.trim().length >= 200 && (
        <AiAction<{ added: number }>
          fn="research"
          label="Pull findings"
          payload={pasted}
          onDone={(r) => { reset(); onAdded(r.added); }}
        />
      )}
    </div>
  );
}

interface FetchedPage { url: string; title: string; text: string; published: string }

/** Where the cursor belongs once `raw` has been renumbered into `next`: same line, same place in its text. */
function caretAfterNumbering(raw: string, next: string, pos: number): number {
  const before = raw.slice(0, pos).split("\n");
  const line = before.length - 1;
  const prefix = before[line].match(/^\s*\d+\.\s?/)?.[0].length ?? 0;
  const col = Math.max(0, before[line].length - prefix);
  const out = next.split("\n");
  let at = 0;
  for (let i = 0; i < line; i++) at += out[i].length + 1;
  return Math.min(at + `${line + 1}. `.length + col, next.length);
}

/** Keeps the links box numbered: "1. ", "2. ", … one per line. Empty stays empty so the placeholder shows. */
function numberLines(text: string) {
  if (text === "") return "";
  return text.split("\n").map((line, i) => `${i + 1}. ${line.replace(/^\s*\d+\.\s?/, "")}`).join("\n");
}
