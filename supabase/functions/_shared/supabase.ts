import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import { UserError } from "./cors.ts";
import { checkUserLimit } from "./rate-limit.ts";

const url = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

/** Service-role client: bypasses RLS. Only use after checking membership. */
export const admin: SupabaseClient = createClient(url, serviceKey, {
  auth: { persistSession: false },
});

/** The AI app that a token was issued to (its OAuth client), or null for the web app. Read it only from a token that was checked. */
function clientOf(token: string): string | null {
  try {
    const claims = JSON.parse(atob((token.split(".")[1] ?? "").replace(/-/g, "+").replace(/_/g, "/"))) as { client_id?: unknown };
    return typeof claims.client_id === "string" && claims.client_id ? claims.client_id : null;
  } catch {
    return null;
  }
}

export async function requireUser(req: Request): Promise<{ id: string; email: string; clientId: string | null }> {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) throw new UserError("Sign in first.", 401);
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) throw new UserError("Your session has expired. Sign in again.", 401);
  // After the token is checked, so the count belongs to a real person. A loop or a runaway script is slowed down here.
  const wait = checkUserLimit(data.user.id);
  if (wait > 0) throw new UserError(`Too many requests. Wait ${wait} seconds and try again.`, 429);
  return { id: data.user.id, email: data.user.email ?? "", clientId: clientOf(token) };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function requireRole(
  userId: string,
  companyId: string,
  role: "member" | "editor",
): Promise<void> {
  if (typeof companyId !== "string" || !UUID.test(companyId)) throw new UserError("Missing or invalid company.");
  const { data, error } = await admin
    .from("memberships")
    .select("role")
    .eq("company_id", companyId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new UserError("You're not a member of this company.", 403);
  if (role === "editor" && data.role !== "editor" && data.role !== "owner") {
    throw new UserError("Only editors can do this.", 403);
  }
}
