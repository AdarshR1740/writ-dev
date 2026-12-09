import { Link } from "react-router-dom";

/** Links to both notices, shown on the sign-in page, in the sidebar and on the notices themselves. */
export function LegalLinks() {
  return (
    <p className="legal-links">
      <Link to="/privacy">Privacy notice</Link>
      <span aria-hidden="true"> · </span>
      <Link to="/terms">Terms of service</Link>
    </p>
  );
}
