import { useEffect, useState } from "react";
import { errorMessage, supabase } from "../../lib/supabase";
import { must } from "../../lib/useLoad";
import { type Piece } from "../../lib/types";
import { ErrorText } from "../ui";

/** The piece's working title and primary keyword, editable on the outline. Each is saved when you leave its box. */
export function TitleFields({ piece, disabled, onSaved, ensure }: { piece: Piece; disabled: boolean; onSaved: () => void; ensure: () => Promise<boolean> }) {
  const [title, setTitle] = useState(piece.title);
  const [keyword, setKeyword] = useState(piece.primary_keyword ?? "");
  const [err, setErr] = useState<string | null>(null);
  // Follow the piece when something else changes it (an SEO fix, or Undo).
  useEffect(() => setTitle(piece.title), [piece.title]);
  useEffect(() => setKeyword(piece.primary_keyword ?? ""), [piece.primary_keyword]);

  async function persist(patch: { title?: string; primary_keyword?: string }) {
    setErr(null);
    try {
      if (!(await ensure())) throw new Error("Someone else is editing the outline. Take over from the banner to save your changes.");
      must(await supabase.from("pieces").update(patch).eq("id", piece.id).select("id"));
      onSaved();
    } catch (e) {
      setErr(errorMessage(e));
    }
  }

  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="title-fields">
        <label className="stack" style={{ gap: 4 }}>
          <span className="small muted">Working title</span>
          <input type="text" value={title} disabled={disabled} maxLength={160} onChange={(e) => setTitle(e.target.value)}
            onBlur={() => { const t = title.trim(); if (t && t !== piece.title) void persist({ title: t }); else setTitle(piece.title); }} />
        </label>
        <label className="stack" style={{ gap: 4 }}>
          <span className="small muted">Primary keyword</span>
          <input type="text" value={keyword} disabled={disabled} maxLength={120} placeholder="The phrase people search for" onChange={(e) => setKeyword(e.target.value)}
            onBlur={() => { const k = keyword.trim(); if (k !== (piece.primary_keyword ?? "")) void persist({ primary_keyword: k }); }} />
        </label>
      </div>
      <ErrorText>{err}</ErrorText>
    </div>
  );
}
