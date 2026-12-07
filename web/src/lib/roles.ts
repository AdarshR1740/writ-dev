import type { Role } from "./types";

/** Owners can do everything editors can. Use this, not `role === "editor"`. */
export function isEditorRole(role: Role | undefined | null): boolean {
  return role === "editor" || role === "owner";
}
