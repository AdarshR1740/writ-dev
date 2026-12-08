import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { errorMessage, supabase } from "../lib/supabase";
import { useSession } from "../lib/session";
import { ErrorText } from "../components/ui";
import { AuthPage } from "./AuthPage";

/** /client-invite/<token>: the person becomes the owner of a new client. */
export function ClientInvitePage() {
  const { token } = useParams();
  const { session, refreshClient, refreshCompanies } = useSession();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    if (!session || !token) return;
    let live = true;
    setBusy(true);
    setError(null);
    (async () => {
      try {
        const { error: err } = await supabase.rpc("accept_client_invitation", { invite_token: token });
        if (err) throw err;
        await Promise.all([refreshClient(), refreshCompanies()]);
        if (live) navigate("/client", { replace: true });
      } catch (err) {
        if (live) {
          setError(errorMessage(err));
          setBusy(false);
        }
      }
    })();
    return () => { live = false; };
    // Accept once per person and token.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user.id, token]);

  if (!session) {
    return <AuthPage intro="You've been invited to set up a client. Sign in or create an account with the email the invite was sent to." />;
  }

  return (
    <div className="auth">
      <div className="auth-box">
        <span className="eyebrow">Invitation</span>
        {busy ? (
          <p className="lede" role="status">Checking your invitation...</p>
        ) : (
          <>
            <h1>This invitation did not work</h1>
            <ErrorText>{error}</ErrorText>
            <div className="row">
              <button type="button" className="btn btn-quiet" onClick={() => supabase.auth.signOut()}>Sign out</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
