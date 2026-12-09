import { lazy, Suspense } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { configured, supabase } from "./lib/supabase";
import { SessionProvider, useSession } from "./lib/session";
import { Layout } from "./components/Layout";
import { Loading } from "./components/ui";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { UnsavedResult } from "./components/UnsavedResult";
import { WarningNotice } from "./components/WarningNotice";
import { AuthPage } from "./pages/AuthPage";

// Each screen loads when it is first opened, so the first page (sign-in) downloads only what it needs.
const PrivacyPage = lazy(() => import("./pages/LegalPage").then((x) => ({ default: x.PrivacyPage })));
const TermsPage = lazy(() => import("./pages/LegalPage").then((x) => ({ default: x.TermsPage })));
const InvitePage = lazy(() => import("./pages/InvitePage").then((x) => ({ default: x.InvitePage })));
const NewCompanyPage = lazy(() => import("./pages/NewCompanyPage").then((x) => ({ default: x.NewCompanyPage })));
const ClientInvitePage = lazy(() => import("./pages/ClientInvitePage").then((x) => ({ default: x.ClientInvitePage })));
const AdminPage = lazy(() => import("./pages/AdminPage").then((x) => ({ default: x.AdminPage })));
const ClientPage = lazy(() => import("./pages/ClientPage").then((x) => ({ default: x.ClientPage })));
const NeedsInvitationPage = lazy(() => import("./pages/NeedsInvitationPage").then((x) => ({ default: x.NeedsInvitationPage })));
const OverviewPage = lazy(() => import("./pages/OverviewPage").then((x) => ({ default: x.OverviewPage })));
const DocSectionPage = lazy(() => import("./pages/DocSectionPage").then((x) => ({ default: x.DocSectionPage })));
const FormatDetailPage = lazy(() => import("./pages/FormatsPage").then((x) => ({ default: x.FormatDetailPage })));
const FormatsPage = lazy(() => import("./pages/FormatsPage").then((x) => ({ default: x.FormatsPage })));
const CardsPage = lazy(() => import("./pages/CardsPage").then((x) => ({ default: x.CardsPage })));
const TeamPage = lazy(() => import("./pages/TeamPage").then((x) => ({ default: x.TeamPage })));
const AiSettingsPage = lazy(() => import("./pages/AiSettingsPage").then((x) => ({ default: x.AiSettingsPage })));
const PiecesPage = lazy(() => import("./pages/PiecesPage").then((x) => ({ default: x.PiecesPage })));
const PiecePage = lazy(() => import("./pages/PiecePage").then((x) => ({ default: x.PiecePage })));
const LibraryPage = lazy(() => import("./pages/LibraryPage").then((x) => ({ default: x.LibraryPage })));
const VoiceMemoryPage = lazy(() => import("./pages/VoiceMemoryPage").then((x) => ({ default: x.VoiceMemoryPage })));
const LeaderVoicesPage = lazy(() => import("./pages/LeaderVoicesPage").then((x) => ({ default: x.LeaderVoicesPage })));
const PromptsPage = lazy(() => import("./pages/PromptsPage").then((x) => ({ default: x.PromptsPage })));
const ClaudePage = lazy(() => import("./pages/ClaudePage").then((x) => ({ default: x.ClaudePage })));
const HistoryPage = lazy(() => import("./pages/HistoryPage").then((x) => ({ default: x.HistoryPage })));
const OAuthConsentPage = lazy(() => import("./pages/OAuthConsentPage").then((x) => ({ default: x.OAuthConsentPage })));
const NewRepurposePage = lazy(() => import("./pages/RepurposePage").then((x) => ({ default: x.NewRepurposePage })));
const RepurposePlanPage = lazy(() => import("./pages/RepurposePage").then((x) => ({ default: x.RepurposePlanPage })));

// The home screen is where most people land. Start fetching its file now, while sign-in loads, instead of after it.
void import("./pages/PiecesPage");

export function App() {
  if (!configured) {
    return (
      <div className="auth">
        <div className="auth-box">
          <h1>Connect Supabase</h1>
          <p className="lede">
            Copy <span className="mono">.env.example</span> to <span className="mono">.env</span>, add your project URL and anon
            key, then restart the dev server. The README walks through it.
          </p>
        </div>
      </div>
    );
  }
  return (
    <SessionProvider>
      {/* The last net: a failure outside any screen shows a message, not a blank page. */}
      <ErrorBoundary>
        <Routed />
      </ErrorBoundary>
      <UnsavedResult />
      <WarningNotice />
    </SessionProvider>
  );
}

function Routed() {
  const { session, ready, companies, company, clientRole, isAdmin } = useSession();
  const { pathname } = useLocation();

  if (!ready) return <div className="auth"><Loading /></div>;

  return (
    <Suspense fallback={<div className="auth"><Loading /></div>}>
    <Routes>
      {/* Public: a person must be able to read these before they sign in. */}
      <Route path="/privacy" element={<PrivacyPage />} />
      <Route path="/terms" element={<TermsPage />} />
      <Route path="/invite/:token" element={<InvitePage />} />
      <Route path="/client-invite/:token" element={<ClientInvitePage />} />
      {/* Only once signed in: before that the sign-in page shows at this same address, then this. */}
      {session && <Route path="/oauth/consent" element={<OAuthConsentPage />} />}
      {/* Any signed-in person may open it; the page itself says "Only a platform admin can open this page." */}
      {session && <Route path="/admin" element={<AdminPage />} />}
      {!session ? (
        <Route path="*" element={<AuthPage />} />
      ) : companies.length === 0 ? (
        clientRole === "owner" ? (
          // A new client owner has no company yet: the client page offers the first one.
          <>
            <Route path="/new-company" element={<NewCompanyPage first />} />
            <Route path="/client" element={<ClientShell />} />
            <Route path="*" element={<Navigate to="/client" replace />} />
          </>
        ) : isAdmin ? (
          // A platform admin with no client and no company goes straight to the admin area.
          <Route path="*" element={<Navigate to="/admin" replace />} />
        ) : (
          // No client, or a client member with no company: nothing to do without an invitation.
          <Route path="*" element={<NeedsInvitationPage />} />
        )
      ) : (
        <>
          <Route path="/new-company" element={<NewCompanyPage />} />
          <Route
            path="*"
            element={
              <Layout key={company!.id}>
                <ErrorBoundary resetKey={pathname}>
                <Suspense fallback={<Loading />}>
                <Routes>
                  {/* Writing is home; the house file is the context behind it. */}
                  <Route path="/" element={<Navigate to="/pieces" replace />} />
                  <Route path="/house-file" element={<OverviewPage />} />
                  <Route path="/setup/:section" element={<DocSectionPage />} />
                  <Route path="/formats" element={<FormatsPage />} />
                  <Route path="/formats/:formatId" element={<FormatDetailPage />} />
                  <Route path="/insights" element={<CardsPage key="insights" mode="insights" />} />
                  <Route path="/data" element={<CardsPage key="data" mode="data" />} />
                  <Route path="/pieces" element={<PiecesPage />} />
                  <Route path="/pieces/:pieceId" element={<PiecePage />} />
                  <Route path="/library" element={<LibraryPage />} />
                  <Route path="/history" element={<HistoryPage />} />
                  <Route path="/repurpose/new" element={<NewRepurposePage />} />
                  <Route path="/repurpose/:planId" element={<RepurposePlanPage />} />
                  <Route path="/voice-memory" element={<VoiceMemoryPage />} />
                  <Route path="/voices" element={<LeaderVoicesPage />} />
                  <Route path="/client" element={<ClientPage />} />
                  <Route path="/team" element={<TeamPage />} />
                  <Route path="/ai" element={<AiSettingsPage />} />
                  <Route path="/prompts" element={<PromptsPage />} />
                  <Route path="/claude" element={<ClaudePage />} />
                  <Route path="*" element={<Navigate to="/pieces" replace />} />
                </Routes>
                </Suspense>
                </ErrorBoundary>
              </Layout>
            }
          />
        </>
      )}
    </Routes>
    </Suspense>
  );
}

/** The client page before any company exists: no sidebar, just the page. */
function ClientShell() {
  return (
    <div className="auth">
      <div className="auth-box">
        <ClientPage />
        <div className="row"><button type="button" className="btn btn-quiet" onClick={() => supabase.auth.signOut()}>Sign out</button></div>
      </div>
    </div>
  );
}
