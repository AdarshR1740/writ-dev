import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { callFunction, errorMessage, supabase } from "../lib/supabase";
import { must, useLoad } from "../lib/useLoad";
import { formatCost } from "../lib/format";
import { useShowCosts } from "../lib/showCosts";
import type { Estimate, ImagePromptKind, Piece, Section } from "../lib/types";
import {
  IMAGE_PROMPT_KINDS,
  KIND_LABELS,
  isImagePromptsLocked,
  isImagePromptsReadOnly,
} from "../lib/imagePrompts";
import { CleanTextarea, CopyButton, ErrorText, Loading, StopButton, StopNotice } from "./ui";
import { useStoppable } from "../lib/useStoppable";
import { useDialogs } from "./Dialogs";

/** Shown after Stop. The server may still finish and save, so it says how to check. */
const STOPPED = "Stopped writing the image prompts. The prompts on screen were not changed. If the server had already started, it may still save new ones: reload the page to check.";

export function ImagePromptsStep({
  piece,
  onChanged,
  onContinue,
}: {
  piece: Piece;
  onChanged: () => void;
  onContinue: () => void;
}) {
  const { confirm } = useDialogs();
  const { data: sections, error: sectionsError } = useLoad(
    async () => must<Section[]>(await supabase.from("piece_sections").select("*").eq("piece_id", piece.id).order("position")),
    [piece.id],
  );

  const [format, setFormat] = useState<"4:5" | "1:1">(piece.image_prompts?.format === "1:1" ? "1:1" : "4:5");
  const [showCaption, setShowCaption] = useState(false);
  const [busy, setBusy] = useState(false);
  const [redoingKind, setRedoingKind] = useState<ImagePromptKind | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [localPrompts, setLocalPrompts] = useState<Record<string, string>>({});
  const [savingKind, setSavingKind] = useState<string | null>(null);
  const [savedKind, setSavedKind] = useState<string | null>(null);

  const stoppable = useStoppable();
  const showCosts = useShowCosts();
  const [estimate, setEstimate] = useState<Estimate | null>(null);

  const locked = isImagePromptsLocked(sections);
  const readOnly = isImagePromptsReadOnly(piece.stage);

  useEffect(() => {
    let active = true;
    if (!showCosts || locked) return;
    void callFunction<Estimate>("ai", { task: "image_prompts", piece_id: piece.id, format, mode: "estimate" })
      .then((est) => { if (active) setEstimate(est); })
      .catch(() => {}); // the cost estimate is only a hint: without it the step still works, and the real run reports its own errors
    return () => { active = false; };
  }, [piece.id, format, showCosts, locked]);

  if (sectionsError) return <ErrorText>{sectionsError}</ErrorText>;
  if (!sections) return <Loading />;

  const storedPrompts = piece.image_prompts?.variants ?? [];
  const hasPrompts = storedPrompts.length > 0;
  const captionText = sections.map((s) => s.content.trim()).filter(Boolean).join("\n\n");

  async function handleWriteAll() {
    if (locked || busy || readOnly) return;
    if (hasPrompts) {
      const anyEdited = storedPrompts.some((v) => v.edited);
      if (anyEdited && !(await confirm({ title: "Replace your edited prompts?", message: "Your edits to the prompts will be lost.", confirmLabel: "Replace", danger: true }))) {
        return;
      }
    }
    setBusy(true);
    setError(null);
    try {
      await callFunction("ai", { task: "image_prompts", piece_id: piece.id, format }, { signal: stoppable.begin() });
      setLocalPrompts({});
      onChanged();
    } catch (err) {
      if (!stoppable.handleStop(err, STOPPED)) setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleRedo(kind: ImagePromptKind) {
    if (busy || readOnly) return;
    const variant = storedPrompts.find((v) => v.kind === kind);
    if (variant?.edited && !(await confirm({ title: "Replace this edited prompt?", message: "Your edits to it will be lost.", confirmLabel: "Replace", danger: true }))) {
      return;
    }
    setRedoingKind(kind);
    setBusy(true);
    setError(null);
    try {
      await callFunction("ai", { task: "image_prompts", piece_id: piece.id, format, only: kind }, { signal: stoppable.begin() });
      setLocalPrompts((prev) => {
        const next = { ...prev };
        delete next[kind];
        return next;
      });
      onChanged();
    } catch (err) {
      if (!stoppable.handleStop(err, STOPPED)) setError(errorMessage(err));
    } finally {
      setRedoingKind(null);
      setBusy(false);
    }
  }

  async function handleBlur(kind: ImagePromptKind) {
    const variant = storedPrompts.find((v) => v.kind === kind);
    if (!variant || readOnly) return;
    const currentText = localPrompts[kind] !== undefined ? localPrompts[kind] : variant.prompt;
    if (currentText === variant.prompt) return;

    const nextVariants = storedPrompts.map((v) => {
      const prompt = localPrompts[v.kind] !== undefined ? localPrompts[v.kind] : v.prompt;
      return {
        kind: v.kind,
        shows: v.shows,
        prompt,
        edited: v.edited || prompt !== v.prompt,
      };
    });

    setSavingKind(kind);
    try {
      const { error: rpcError } = await supabase.rpc("save_image_prompts", {
        p_piece: piece.id,
        p_variants: nextVariants,
        p_format: format,
      });
      if (rpcError) throw rpcError;
      setSavedKind(kind);
      setTimeout(() => setSavedKind((cur) => (cur === kind ? null : cur)), 1500);
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSavingKind(null);
    }
  }

  return (
    <div className="stack-lg">
      <div
        className="card row"
        style={{
          borderLeft: "3px solid var(--pencil)",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
          flexWrap: "wrap",
        }}
      >
        <span className="small">Built from your idea, your caption and the Visual style document.</span>
        <div className="row" style={{ alignItems: "center", gap: 10 }}>
          {showCosts && estimate?.cost_usd !== undefined && (
            <span className="small muted">{formatCost(estimate.cost_usd)}</span>
          )}
          {!readOnly && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || locked}
              title={locked ? "Write the caption first." : undefined}
              onClick={handleWriteAll}
            >
              {busy && !redoingKind ? "Writing 3 prompts…" : "Write 3 prompts"}
            </button>
          )}
          {busy && <StopButton small={false} onClick={stoppable.stop} />}
          {locked && <span className="small muted disabled-reason">Write the caption first.</span>}
        </div>
      </div>

      <div className="row" style={{ alignItems: "center", gap: 16, flexWrap: "wrap" }}>
        <label className="row" style={{ alignItems: "center", gap: 6 }}>
          <span className="small muted">Format:</span>
          <select
            value={format}
            disabled={readOnly || busy}
            onChange={(e) => setFormat(e.target.value as "4:5" | "1:1")}
          >
            <option value="4:5">4:5 feed</option>
            <option value="1:1">1:1 square</option>
          </select>
        </label>
        <Link to="/setup/visual-style" className="small">Visual style</Link>
        <button
          type="button"
          className="btn btn-quiet btn-small"
          onClick={() => setShowCaption((v) => !v)}
        >
          Caption: {showCaption ? "hide" : "show"}
        </button>
      </div>

      {showCaption && (
        <div
          className="card small"
          style={{
            whiteSpace: "pre-wrap",
            background: "var(--sunken)",
            padding: "12px 16px",
          }}
        >
          {captionText || "No caption text written yet."}
        </div>
      )}

      <ErrorText>{error}</ErrorText>
      <StopNotice>{stoppable.notice}</StopNotice>

      {hasPrompts && (
        <div className="stack" style={{ gap: 16 }}>
          {IMAGE_PROMPT_KINDS.map((kind) => {
            const variant = storedPrompts.find((v) => v.kind === kind);
            if (!variant) return null;
            const currentPrompt = localPrompts[kind] !== undefined ? localPrompts[kind] : variant.prompt;
            const isRedoing = redoingKind === kind;
            return (
              <div key={kind} className="card stack" style={{ gap: 10 }}>
                <div className="row" style={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
                  <div className="row" style={{ alignItems: "baseline", gap: 8 }}>
                    <strong>{KIND_LABELS[kind]}</strong>
                    {variant.shows && <span className="small muted">{variant.shows}</span>}
                  </div>
                  <div className="row" style={{ alignItems: "center", gap: 8 }}>
                    {savingKind === kind && <span className="small faint">saving…</span>}
                    {savedKind === kind && <span className="small faint">saved</span>}
                    {!readOnly && (
                      <button
                        type="button"
                        className="btn btn-small"
                        disabled={busy}
                        onClick={() => handleRedo(kind)}
                      >
                        {isRedoing ? "Writing…" : "Redo this one"}
                      </button>
                    )}
                    <CopyButton text={currentPrompt} label="Copy prompt" />
                  </div>
                </div>
                <CleanTextarea
                  rows={4}
                  value={currentPrompt}
                  readOnly={readOnly}
                  onChange={(e) => setLocalPrompts((prev) => ({ ...prev, [kind]: e.target.value }))}
                  onBlur={() => void handleBlur(kind)}
                  placeholder="Prompt text"
                />
              </div>
            );
          })}
        </div>
      )}

      <div
        className="row"
        style={{
          justifyContent: "space-between",
          alignItems: "center",
          marginTop: 24,
          paddingTop: 16,
          borderTop: "1px solid var(--rule)",
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <span className="small muted">
          Prompts are AI-written. The sign-off record will say so. Edit any prompt before you copy it.
        </span>
        <button type="button" className="btn btn-primary" onClick={onContinue}>
          Send to sign-off →
        </button>
      </div>
    </div>
  );
}
