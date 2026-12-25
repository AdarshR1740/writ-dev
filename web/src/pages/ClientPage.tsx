import { useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useSession } from "../lib/session";
import { must, useLoad } from "../lib/useLoad";
import { ErrorText } from "../components/ui";

interface Visit { created_at: string; company_id: string | null; company_name: string | null; action: string; visitor: string }

const WHAT: Record<string, string> = { read_company: "Read a company", list_clients: "Listed clients", list_log: "Read the access log" };

/** The client's companies, and (client owner only) when Writ staff read them. Owners and editors reach this page. */
export function ClientPage() {
  const { companies, clientRole, selectCompany } = useSession();
  const navigate = useNavigate();
  const isOwner = clientRole === "owner";
  const log = useLoad(async () => (isOwner ? must<Visit[]>(await supabase.rpc("client_access_log")) : []), [isOwner]);

  return (
    <div className="page page-text">
      <div className="row">
        <h1>Your client</h1>
        <span className="spacer" />
        <button type="button" className="btn btn-primary" onClick={() => navigate("/new-company")}>Add a company</button>
      </div>

      {companies.length === 0 ? (
        <p className="lede">Add your first company to start.</p>
      ) : (
        <ul className="stack" style={{ listStyle: "none", padding: 0 }}>
          {companies.map((c) => (
            <li key={c.id} className="card row">
              <strong>{c.name}</strong>
              <span className="spacer" />
              <button type="button" className="btn btn-quiet btn-small" onClick={() => { selectCompany(c.id); navigate("/"); }}>Open</button>
            </li>
          ))}
        </ul>
      )}

      {isOwner && (
        <section className="stack">
          <h2>Admin access log</h2>
          {log.loading && !log.data ? (
            <p className="muted" aria-live="polite">Loading...</p>
          ) : log.error ? (
            <>
              <ErrorText>Could not load. Try again.</ErrorText>
              <div className="row"><button type="button" className="btn btn-quiet" onClick={() => log.reload()}>Retry</button></div>
            </>
          ) : log.data && log.data.length === 0 ? (
            <p className="small muted">No admin visits.</p>
          ) : (
            <table className="plain">
              <thead><tr><th>Time</th><th>Company</th><th>What</th><th>Who</th></tr></thead>
              <tbody>
                {(log.data ?? []).map((v, i) => (
                  <tr key={`${v.created_at}-${i}`}>
                    <td>{new Date(v.created_at).toLocaleString()}</td>
                    <td>{v.company_name ?? "-"}</td>
                    <td>{WHAT[v.action] ?? v.action}</td>
                    <td>{v.visitor}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </div>
  );
}
