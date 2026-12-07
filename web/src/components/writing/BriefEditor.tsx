import { useState } from "react";
import { supabase } from "../../lib/supabase";
import { type BriefBullet, type Section } from "../../lib/types";
import { AiAction, ErrorText } from "../ui";
import { ItemList } from "./ItemList";
import { useItems } from "./useItems";

export function BriefEditor({ section, scope, blocked, onConfirmed }: { section: Section; scope: string | null; blocked: string | null; onConfirmed: () => void }) {
  const [bullets, setBullets] = useState<BriefBullet[]>(section.brief ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data: items } = useItems(section.piece_id, scope);
  const number = (id: string) => (items ?? []).findIndex((i) => i.id === id) + 1;

  return (
    <div className="workbench">
      <section className="doc-surface" aria-label="Section brief">
        <header>
          <strong>Brief</strong>
          <span className="small muted">Crisp bullets only, so the writing stays yours.</span>
        </header>
        <div className="stack" style={{ padding: "18px 20px 22px" }}>
          {blocked && <p className="notice info">{blocked}</p>}
          {bullets.length === 0 ? (
            <p className="muted small">Ask the AI for a brief from this section's approved research and the analysis, or write the bullets yourself.</p>
          ) : (
            <ul className="brief-edit">
              {bullets.map((b, i) => (
                <li key={i}>
                  <input type="text" value={b.text} onChange={(e) => setBullets(bullets.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} aria-label={`Bullet ${i + 1}`} />
                  <span className="refs">{b.refs.map((r) => <span key={r} className="tag" title={(items ?? []).find((x) => x.id === r)?.statement}>[{number(r)}]</span>)}</span>
                  <button type="button" className="btn btn-quiet btn-small btn-danger" onClick={() => setBullets(bullets.filter((_, j) => j !== i))} aria-label="Remove bullet">✕</button>
                </li>
              ))}
            </ul>
          )}
          <div className="row">
            <button type="button" className="btn btn-small" onClick={() => setBullets([...bullets, { text: "", refs: [] }])}>Add bullet</button>
            <span className="spacer" />
            <AiAction<{ bullets: BriefBullet[] }>
              label={bullets.length ? "Suggest again" : "Suggest a brief"}
              primary={bullets.length === 0}
              disabled={Boolean(blocked)}
              reason="Not yet: see the note above"
              payload={{ task: "section_brief", section_id: section.id }}
              onDone={(r) => setBullets(r.bullets)}
            />
          </div>
          <ErrorText>{error}</ErrorText>
          <div className="row">
            <button type="button" className="btn btn-primary" disabled={busy || Boolean(blocked) || !bullets.some((b) => b.text.trim())} onClick={async () => {
              setBusy(true);
              setError(null);
              const { error: err } = await supabase.rpc("confirm_brief", { target_section: section.id, bullets: bullets.filter((b) => b.text.trim()) });
              if (err) { setError(err.message); setBusy(false); } else onConfirmed();
            }}>
              Confirm brief and start writing
            </button>
          </div>
        </div>
      </section>
      <aside className="rail" aria-label="Approved research">
        <h3>Approved for this section</h3>
        <ItemList items={items} />
      </aside>
    </div>
  );
}
