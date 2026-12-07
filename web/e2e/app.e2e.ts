import { expect, test } from "@playwright/test";
import { DEV_EMAIL, SEED_PIECE_LINK, expectNoSeriousA11yIssues, signIn } from "./helpers";

// These cover what needs no AI provider: signing in, the piece list, starting a piece, and moving around a piece.
// The steps that call an AI model (analysis, research, drafting) are covered by the handler tests, not here.

test.describe("signed out", () => {
  test("the sign-in page has no serious accessibility problems", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Sign in", level: 1 })).toBeVisible();
    await expectNoSeriousA11yIssues(page);
  });

  test("a wrong password shows an error and stays on the sign-in page", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("Email").fill(DEV_EMAIL);
    await page.getByLabel("Password").fill("not-the-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Sign in", level: 1 })).toBeVisible();
  });
});

test.describe("signed in", () => {
  test.beforeEach(async ({ page }) => { await signIn(page); });

  test("lands on the piece list and shows the seeded piece", async ({ page }) => {
    await expect(page).toHaveURL(/\/pieces$/);
    await expect(page.getByRole("link", { name: SEED_PIECE_LINK })).toBeVisible();
    await expectNoSeriousA11yIssues(page);
  });

  test("opens a piece at its first step", async ({ page }) => {
    await page.getByRole("link", { name: SEED_PIECE_LINK }).first().click();
    await expect(page).toHaveURL(/\/pieces\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("region", { name: "Scope" })).toBeVisible();
    await expectNoSeriousA11yIssues(page);
  });

  test("starts a new piece without a format and opens it", async ({ page }) => {
    await page.getByRole("button", { name: /Start (a|your first) piece/ }).click();
    const dialog = page.getByRole("dialog", { name: "Start a piece" });
    await dialog.getByRole("combobox").click();
    // The picker also holds a hidden native select with the same option, so look inside the open list.
    await page.getByRole("listbox", { name: "Format" }).getByRole("option", { name: /No format/ }).click();
    await dialog.getByLabel(/Working title/).fill("E2E test piece");
    await expectNoSeriousA11yIssues(page);
    await dialog.getByRole("button", { name: "Start piece" }).click();
    await expect(page).toHaveURL(/\/pieces\/[0-9a-f-]{36}$/);
    await expect(page.getByText("E2E test piece").first()).toBeVisible();
  });

  test("signs out", async ({ page }) => {
    await page.getByRole("button", { name: "Sign out" }).filter({ visible: true }).first().click();
    await expect(page.getByRole("heading", { name: "Sign in", level: 1 })).toBeVisible();
  });
});
