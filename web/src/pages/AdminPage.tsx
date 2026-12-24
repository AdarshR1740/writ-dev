import { useState } from "react";
import { Link } from "react-router-dom";
import { errorMessage, supabase } from "../lib/supabase";
import { useSession } from "../lib/session";
import { must, useLoad } from "../lib/useLoad";
import { CopyButton, ErrorText, Tabs } from "../components/ui";

interface AdminClient {
  client_id: string;
  client_name: string;
  owner_email: string | null;
  company_count: number;
  person_count: number;
  companies: { id: string; name: string }[];
}
interface CompanyRead {
  company: { id: string; name: string };
  team: { display_name: string | null; email: string; role: string }[];
  page: number;
  page_size: number;
  pieces_total: number;
  pieces: { id: string; title: string; status: string; sections: { heading: string; text: string }[] }[];
  context_documents: { id: string; kind: string; content: string }[];
  usage: { month: string; calls: number; input_tokens: number; output_tokens: number; cost_usd: number | null }[];
}
interface LogRow {
  id: string;
  created_at: string;
  admin_email: string | null;
  client_name: string | null;
  company_name: string | null;
  action: string;
}

const WHAT: Record<string, string> = { read_company: "Read a company", list_clients: "Listed clients", list_log: "Read the access log" };

function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <>
      <ErrorText>Could not load. Try again.</ErrorText>
      <div className="row"><button type="button" className="btn btn-quiet" onClick={onRetry}>Retry</button></div>
    </>
  );
}

/** /admin: platform admins only. Every read here is logged by the database. */
export function AdminPage() {
  const { isAdmin } = useSession();
  const [tab, setTab] = useState<"clients" | "log">("clients");
  if (!isAdmin) {
    return (
      <div className="auth">
        <div className="auth-box">
          <p className="lede">Only a platform admin can open this page.</p>
          <div className="row"><Link to="/">Back</Link></div>
        </div>
      </div>
    );
  }
  return (
    <div className="stack" style={{ maxWidth: 1128, margin: "0 auto", padding: 24 }}>
      <div className="row"><h1>Admin</h1><span className="spacer" /><Link to="/">Back to Writ</Link></div>
      <Tabs value={tab} onChange={setTab} options={[{ value: "clients", label: "Clients" }, { value: "log", label: "Access log" }]} />
      {tab === "clients" ? <Clients /> : <AccessLog />}
    </div>
  );
}

function Clients() {
  const list = useLoad(async () => must<AdminClient[]>(await supabase.rpc("admin_list_clients")), []);
  const [inviting, setInviting] = useState(false);
  const [open, setOpen] = useState<AdminClient | null>(null);
  const [company, setCompany] = useState<{ id: string; name: string } | null>(null);

  if (company) return <CompanyView company={company} onBack={() => setCompany(null)} />;
  if (open) {
    return (
      <div className="stack">
        <div className="row"><button type="button" className="btn btn-quiet" onClick={() => setOpen(null)}>Back to clients</button></div>
        <h2>{open.client_name}</h2>
        {open.companies.length === 0 ? <p className="muted">This client has no companies.</p> : open.companies.map((c) => (
          <div key={c.id} className="card row">
            <strong>{c.name}</strong><span className="spacer" />
            <button type="button" className="btn btn-quiet btn-small" onClick={() => setCompany(c)}>Read</button>
          </div>
        ))}
      </div>
    );
  }
  if (inviting) return <InviteClient onDone={() => { setInviting(false); void list.reload(); }} />;
  if (list.loading && !list.data) return <p className="muted" aria-live="polite">Loading clients...</p>;
  if (list.error) return <LoadError onRetry={() => void list.reload()} />;
  if (!list.data || list.data.length === 0) {
    return (
      <div className="stack">
        <p className="lede">No clients yet. Invite one.</p>
        <div className="row"><button type="button" className="btn btn-primary" onClick={() => setInviting(true)}>Invite a client</button></div>
      </div>
    );
  }
  return (
    <div className="stack">
      <div className="row"><span className="spacer" /><button type="button" className="btn btn-primary" onClick={() => setInviting(true)}>Invite a client</button></div>
      <table className="plain">
        <thead><tr><th>Client</th><th>Client owner</th><th>Companies</th><th>People</th></tr></thead>
        <tbody>
          {list.data.map((c) => (
            <tr key={c.client_id}>
              <td><button type="button" className="btn btn-quiet" onClick={() => setOpen(c)}>{c.client_name}</button></td>
              <td>{c.owner_email ?? "-"}</td>
              <td>{c.company_count}</td>
              <td>{c.person_count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function InviteClient({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const token = must<string>(await supabase.rpc("create_client_invitation", { client_name: name, invite_email: email }));
      setLink(`${window.location.origin}/client-invite/${token}`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (link) {
    return (
      <div className="stack">
        <p>Invite link (send it to {email}):</p>
        <div className="row"><code className="mono">{link}</code><CopyButton text={link} /></div>
        <div className="row"><button type="button" className="btn btn-quiet" onClick={onDone}>Done</button></div>
      </div>
    );
  }
  return (
    <form className="stack" onSubmit={create}>
      <label className="field"><span>Client name</span><input type="text" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="field"><span>Email</span><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <ErrorText>{error}</ErrorText>
      <div className="row">
        <button type="submit" className="btn btn-primary" disabled={busy || !name.trim() || !email.trim()}>Create invite</button>
        <button type="button" className="btn btn-quiet" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

function CompanyView({ company, onBack }: { company: { id: string; name: string }; onBack: () => void }) {
  const [page, setPage] = useState(1);
  const read = useLoad(async () => must<CompanyRead>(await supabase.rpc("admin_read_company", { target_company: company.id, page })), [company.id, page]);
  const d = read.data;
  return (
    <div className="stack">
      <div className="row"><button type="button" className="btn btn-quiet" onClick={onBack}>Back</button></div>
      <p className="notice" role="note">Read-only admin view. This visit is logged.</p>
      <h2>{company.name}</h2>
      {read.loading && !d ? <p className="muted" aria-live="polite">Loading...</p> : read.error ? <LoadError onRetry={() => void read.reload()} /> : d && (
        <>
          <section className="stack"><h3>Team</h3>
            {d.team.map((m) => <div key={m.email} className="small">{m.display_name || m.email} · {m.email} · {m.role}</div>)}
          </section>
          <section className="stack"><h3>Pieces ({d.pieces_total})</h3>
            {d.pieces.map((p) => (
              <details key={p.id} className="card">
                <summary><strong>{p.title}</strong> <span className="small muted">{p.status}</span></summary>
                {p.sections.map((s, i) => <div key={i}><h4>{s.heading}</h4><p style={{ whiteSpace: "pre-wrap" }}>{s.text}</p></div>)}
              </details>
            ))}
            <div className="row">
              <button type="button" className="btn btn-quiet btn-small" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
              <span className="small muted">Page {d.page}</span>
              <button type="button" className="btn btn-quiet btn-small" disabled={d.page * d.page_size >= d.pieces_total} onClick={() => setPage(page + 1)}>Next</button>
            </div>
          </section>
          <section className="stack"><h3>Context documents</h3>
            {d.context_documents.map((x) => <details key={x.id} className="card"><summary>{x.kind}</summary><p style={{ whiteSpace: "pre-wrap" }}>{x.content}</p></details>)}
          </section>
          <section className="stack"><h3>Usage by month</h3>
            {d.usage.length === 0 ? <p className="small muted">No usage.</p> : (
              <table className="plain"><thead><tr><th>Month</th><th>Calls</th><th>Input tokens</th><th>Output tokens</th><th>Cost (USD)</th></tr></thead>
                <tbody>{d.usage.map((u) => <tr key={u.month}><td>{u.month}</td><td>{u.calls}</td><td>{u.input_tokens}</td><td>{u.output_tokens}</td><td>{u.cost_usd ?? "-"}</td></tr>)}</tbody></table>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function AccessLog() {
  const log = useLoad(async () => must<LogRow[]>(await supabase.rpc("admin_list_access_log", { page: 1 })), []);
  if (log.loading && !log.data) return <p className="muted" aria-live="polite">Loading...</p>;
  if (log.error) return <LoadError onRetry={() => void log.reload()} />;
  return (
    <table className="plain">
      <thead><tr><th>Time</th><th>Admin</th><th>Client</th><th>Company</th><th>What</th></tr></thead>
      <tbody>
        {(log.data ?? []).map((r) => (
          <tr key={r.id}>
            <td>{new Date(r.created_at).toLocaleString()}</td><td>{r.admin_email ?? "-"}</td>
            <td>{r.client_name ?? "-"}</td><td>{r.company_name ?? "-"}</td><td>{WHAT[r.action] ?? r.action}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
