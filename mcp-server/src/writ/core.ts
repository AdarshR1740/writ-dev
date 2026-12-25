import type { Recipe } from "./setup.js";

/**
 * Everything the MCP tools do against Writ, as plain functions over a signed-in Supabase client. The client carries the
 * writer's own login, so Writ's row-level security decides what they can see and change, exactly as in the web app.
 */

export class WritError extends Error {}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function must<T>(r: { data: T | null; error: { message: string } | null }, what: string): T {
  if (r.error) throw new WritError(`${what}: ${r.error.message}`);
  if (r.data === null) throw new WritError(`${what}: not found (or you don't have access).`);
  return r.data;
}

export interface PieceRow {
  id: string;
  code: string;
  /** All versions of a piece share its code. */
  version: number;
  title: string;
  topic: string;
  primary_keyword: string;
  goal: string;
  audience_notes: string;
  stage: string;
  company_id: string;
  format_id: string | null;
  outline_confirmed_at: string | null;
  recipe: Recipe | null;
  updated_at: string;
}

export interface SectionRow {
  id: string;
  piece_id: string;
  position: number;
  /** 2 for a main heading (H2), 3 for a sub-heading (H3) under the main heading above it. Missing on a Writ database that predates sub-headings. */
  level?: number;
  depth?: string;
  heading: string;
  purpose: string;
  status: "research" | "brief" | "writing" | "written";
  brief: { text: string; refs: string[] }[] | null;
  content: string;
  ai_draft: string | null;
  structure: { type?: string; name?: string; note?: string }[] | null;
  points: { points?: { point: string; direction: string; evidence: string; refs: string[]; sub_section: string }[] } | null;
  expectation_ids: string[];
}
