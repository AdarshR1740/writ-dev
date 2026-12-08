import type { Role } from "./types";

/** Owners can do everything editors can. Use this, not `role === "editor"`. */
export function isEditorRole(role: Role | undefined | null): boolean {
  return role === "editor" || role === "owner";
}

/** Who may add a company: the client owner, or an editor or owner of any company, and only inside a client. */
export function canAddCompany(
  clientId: string | null,
  clientRole: "owner" | "member" | null,
  companies: { role: Role }[],
): boolean {
  if (!clientId) return false;
  return clientRole === "owner" || companies.some((c) => isEditorRole(c.role));
}
