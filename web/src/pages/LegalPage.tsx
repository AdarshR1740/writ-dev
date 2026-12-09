import { Link } from "react-router-dom";
import { MiniMarkdown } from "../lib/miniMarkdown";
import { LegalLinks } from "../components/LegalLinks";
import privacy from "../../../PRIVACY.md?raw";
import terms from "../../../TERMS.md?raw";

/** One shared source: the notices live at the repo root and this page shows them as they are written. */
function LegalPage({ source }: { source: string }) {
  return (
    <main className="legal" id="main">
      <p className="eyebrow"><Link to="/">← Back to Writ</Link></p>
      <article className="legal-body"><MiniMarkdown source={source} /></article>
      <LegalLinks />
    </main>
  );
}

export const PrivacyPage = () => <LegalPage source={privacy} />;
export const TermsPage = () => <LegalPage source={terms} />;
