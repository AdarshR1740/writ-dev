import AxeBuilder from "@axe-core/playwright";
import { createClient } from "@supabase/supabase-js";
import { expect, type Page } from "@playwright/test";

// The development user that supabase/seed.sql makes in a local database. It exists nowhere else.
export const DEV_EMAIL = "dev@writ.test";
export const DEV_PASSWORD = "dev-password-1";
// The list shows a piece's keyword as its headline when it has one; the seeded piece's keyword is "demand planning".
export const SEED_PIECE_LINK = /demand planning/;

export async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Email").fill(DEV_EMAIL);
  await page.getByLabel("Password").fill(DEV_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Write", level: 1 })).toBeVisible();
}

/** Fails the test on any serious or critical accessibility problem on the page as it is now. */
export async function expectNoSeriousA11yIssues(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} element(s), first: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
}

export interface SeedSection { heading: string; purpose?: string; level?: 2 | 3; points?: number[] }

type Answer = { data: unknown; error: { message: string } | null };
const ok = <R extends Answer>(r: R): NonNullable<R["data"]> => { if (r.error) throw new Error(r.error.message); return r.data as NonNullable<R["data"]>; };

/** The development user, on the address and key the app under test uses. */
async function devClient() {
  const db = createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  ok(await db.auth.signInWithPassword({ email: DEV_EMAIL, password: DEV_PASSWORD }));
  return db;
}

/**
 * Makes a piece that has reached the Outline step, through the same database functions the app uses, and returns its id.
 */
export async function pieceAtOutline(title: string, points: string[], sections: SeedSection[]): Promise<string> {
  const db = await devClient();
  const company = ok(await db.from("companies").select("id").limit(1).single()).id;
  const piece = ok(await db.rpc("create_piece", {
    target_company: company, piece_title: title, piece_topic: "weekly demand planning", keyword: "demand planning", format: null, piece_goal: "", audience: "", timing: "",
  })) as string;
  const expectations = points.map((text, i) => ({ id: `e${i + 1}`, text }));
  ok(await db.from("piece_contracts").update({ core_question: "Does weekly planning pay off?", expectations }).eq("piece_id", piece).select("piece_id"));
  ok(await db.rpc("confirm_contract", { target_piece: piece }));
  ok(await db.rpc("complete_piece_research", { target_piece: piece }));
  ok(await db.rpc("save_outline", {
    target_piece: piece,
    sections: sections.map((s) => ({ heading: s.heading, purpose: s.purpose ?? "", level: s.level ?? 2, expectation_ids: (s.points ?? []).map((n) => `e${n}`) })),
  }));
  return piece;
}

/** Saves a result of the alignment check, as if it had just run, with one problem about the section with this number. */
export async function saveAlignment(piece: string, section: number) {
  const db = await devClient();
  const rows = ok(await db.from("piece_sections").select("id").eq("piece_id", piece).order("position"));
  const basis = ok(await db.rpc("outline_basis", { target_piece: piece }));
  ok(await db.from("pieces").update({ outline_alignment: {
    checked_at: new Date().toISOString(), verdict: "mostly", core_question: { status: "answered", text: "The first two sections answer it together." },
    problems: [{ section_id: rows[section - 1].id, title: `"Heading ${section}" pulls away from the idea`, text: "It is about trust in general, not about planning." }],
    skipped: ["goal"], basis,
  } }).eq("id", piece).select("id"));
}

export interface WritingSeed extends SeedSection {
  /** Its text. Left out: ready to write, with none. */
  text?: string;
  /** Not prepared: it stays at its research. */
  unprepared?: boolean;
  written?: boolean;
  /** More columns of the section, such as the result of a check. */
  set?: Record<string, unknown>;
}

/** Makes a piece at the Writing step, with its sections as far as given, and returns its id. */
export async function pieceAtWriting(title: string, points: string[], sections: WritingSeed[]): Promise<string> {
  const piece = await pieceAtOutline(title, points, sections);
  const db = await devClient();
  ok(await db.rpc("confirm_outline", { target_piece: piece }));
  const rows = ok(await db.from("piece_sections").select("id").eq("piece_id", piece).order("position"));
  for (const [i, s] of sections.entries()) {
    if (s.unprepared) continue;
    const id = rows[i].id;
    ok(await db.rpc("complete_section_research", { target_section: id }));
    ok(await db.rpc("confirm_brief", { target_section: id, bullets: [{ text: "Say why it matters", refs: [] }] }));
    if (s.text) ok(await db.from("piece_sections").update({ content: s.text }).eq("id", id).select("id"));
    if (s.set) ok(await db.from("piece_sections").update(s.set).eq("id", id).select("id"));
    if (s.written) ok(await db.rpc("complete_section", { target_section: id }));
  }
  return piece;
}
