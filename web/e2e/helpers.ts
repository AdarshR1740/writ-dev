import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

// The development user that supabase/seed.sql makes in a local database. It exists nowhere else.
export const DEV_EMAIL = "dev@writ.test";
export const DEV_PASSWORD = "dev-password-1";
export const SEED_PIECE = "Why weekly demand planning works";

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
