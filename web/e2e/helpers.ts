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

/**
 * Makes a piece that has reached the Outline step, through the same database functions the app uses, and returns its id. It uses
 * the address and key the app under test uses.
 */
export async function pieceAtOutline(title: string, points: string[], sections: SeedSection[]): Promise<string> {
  const db = createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const ok = <R extends { data: unknown; error: { message: string } | null }>(r: R): NonNullable<R["data"]> => { if (r.error) throw new Error(r.error.message); return r.data as NonNullable<R["data"]>; };
  ok(await db.auth.signInWithPassword({ email: DEV_EMAIL, password: DEV_PASSWORD }));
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
