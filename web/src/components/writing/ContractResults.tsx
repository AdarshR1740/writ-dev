import { shownWords } from "../../lib/passages";
import { type CheckResult } from "../../lib/types";

export function ContractResults({ results }: { results: CheckResult[] }) {
  return (
    <ul className="contract-results">
      {results.map((r) => (
        <li key={r.expectation_id} className={r.status}>
          <span className={`tag ${r.status === "met" ? "ok" : r.status === "partly" ? "flag" : ""}`}>{r.status}</span>
          <div className="stack" style={{ gap: 4 }}>
            <span>{r.text}</span>
            {r.evidence && <q className="small muted">{shownWords(r.evidence)}</q>}
            {r.status !== "met" && r.gap && <span className="small">{r.gap}</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}
