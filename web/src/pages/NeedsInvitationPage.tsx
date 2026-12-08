import { supabase } from "../lib/supabase";

/** Signed in, but in no client and not an admin: Writ is by invitation only. */
export function NeedsInvitationPage() {
  return (
    <div className="auth">
      <div className="auth-box">
        <span className="eyebrow">Invitation needed</span>
        <h1>You need an invitation to use Writ.</h1>
        <p className="lede">You need an invitation to use Writ. Ask your team's owner or Writ for a link.</p>
        <div className="row">
          <button type="button" className="btn btn-quiet" onClick={() => supabase.auth.signOut()}>Sign out</button>
        </div>
      </div>
    </div>
  );
}
