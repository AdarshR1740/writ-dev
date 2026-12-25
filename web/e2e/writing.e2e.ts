import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectNoSeriousA11yIssues, pieceAtWriting, signIn } from "./helpers";

// What only a real browser can show on the Writing page: the bars that stay on screen, what fits side by side, and the marks.

const ran = { checked_at: "2026-12-24T00:00:00Z", rev: 1 };
const LONG = Array.from({ length: 30 }, (_, i) => `Paragraph ${i + 1}. A plan does not fail in the model. It fails one step later, when a **good answer** reaches a team with no rule for it.`).join("\n\n");
const points = { titles: ["Who owns it?"], points: [{ point: "Nobody owns the answer", direction: "Show one alert.", evidence: "", refs: [], sub_section: "" }], extra_sub_sections: [], thin: [], prepared_at: ran.checked_at };
const flagged = {
  points,
  fact_check: { ...ran, flags: [
    { sentence: "Paragraph 20. A plan does not fail in the model.", kind: "mismatch", issue: "The research says it does.", item_id: null },
    { sentence: "Paragraph 2. A plan does not fail in the model.", kind: "unsupported", issue: "No source says this.", item_id: null },
  ] },
  prose_check: { ...ran, flags: [{ kind: "unexplained", original: "Paragraph 3. A plan does not fail in the model.", issue: "Say why.", replacement: "Paragraph 3. A plan does not fail in the model, because the model is right." }] },
};

async function openPiece(page: Page, title: string, set: Record<string, unknown> = { points }) {
  const id = await pieceAtWriting(title, ["Explain the cause"], [
    { heading: "Why plans fail one step after the model", purpose: "Shows where it goes wrong.", points: [1], text: LONG, set },
    { heading: "What to do about it", text: "A rule for each alert.", set: { points } },
    { heading: "Where to start", unprepared: true },
  ]);
  await signIn(page);
  await page.goto(`/pieces/${id}`);
  await expect(text(page)).toBeVisible();
}
const text = (page: Page) => page.getByLabel("Section text");
const list = (page: Page) => page.getByRole("navigation", { name: "Sections" });
const panel = (page: Page) => page.getByRole("complementary", { name: "Points and sources" });
const box = async (l: Locator) => (await l.boundingBox())!;

test("the toolbar and the bottom bar stay on screen, and never cover the line being typed", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  await openPiece(page, "Long text");
  const toolbar = page.getByRole("toolbar", { name: "Formatting" });
  const done = page.getByRole("button", { name: "Mark section written" });
  /** The line the cursor is on, between the two bars. */
  const caretIsClear = async () => {
    const top = await box(toolbar);
    const bottom = await box(page.locator(".writer-foot"));
    await expect.poll(() => page.evaluate(() => {
      const range = getSelection()!.getRangeAt(0);
      const r = range.getClientRects()[0] ?? (range.startContainer as Element).getBoundingClientRect();
      return [r.top, r.bottom];
    })).toEqual([expect.any(Number), expect.any(Number)]);
    const [from, to] = await page.evaluate(() => {
      const range = getSelection()!.getRangeAt(0);
      const r = range.getClientRects()[0] ?? (range.startContainer as Element).getBoundingClientRect();
      return [r.top, r.bottom];
    });
    expect(from).toBeGreaterThanOrEqual(top.y + top.height - 1);
    expect(to).toBeLessThanOrEqual(bottom.y + 1);
  };
  await text(page).getByText("Paragraph 15.").click();
  await expect(toolbar).toBeInViewport({ ratio: 1 });
  await expect(done).toBeInViewport({ ratio: 1 });
  expect((await box(toolbar)).y).toBeLessThanOrEqual(1);
  await page.keyboard.press("End");
  for (let i = 0; i < 12; i += 1) { await page.keyboard.press("Enter"); await page.keyboard.type("New"); }
  await caretIsClear();
  for (let i = 0; i < 40; i += 1) await page.keyboard.press("ArrowUp");
  await caretIsClear();
  await expect(page.getByText("saved", { exact: true })).toBeVisible();
});

test("the panel is beside the text, under it, or the list is above it, by the width of the content", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openPiece(page, "Widths");
  const unfolded = list(page).getByText("Sections", { exact: true });
  // Both fit, so the list is a strip.
  await expect(panel(page)).toBeVisible();
  await expect(unfolded).toBeHidden();
  let words = await box(text(page));
  expect((await box(panel(page))).x).toBeGreaterThan(words.x + words.width);
  await page.getByRole("button", { name: "Close points and sources" }).click();
  await expect(unfolded).toBeVisible();
  words = await box(text(page));
  expect((await box(list(page))).x + (await box(list(page))).width).toBeLessThan(words.x);
  await page.getByRole("button", { name: "Points and sources" }).click();
  // Under 820 px of content: the panel is under the text, and the list stays open beside it.
  await page.setViewportSize({ width: 1020, height: 800 });
  await expect(unfolded).toBeVisible();
  words = await box(text(page));
  expect((await box(panel(page))).y).toBeGreaterThan(words.y + words.height);
  expect((await box(list(page))).x + (await box(list(page))).width).toBeLessThan(words.x);
  // The same window has more room once the sidebar is folded: the content counts, not the window.
  await page.getByRole("button", { name: /collapse|hide|shrink|fold/i }).first().click();
  await expect(unfolded).toBeHidden();
  // Under 640 px the list is above the text.
  await page.setViewportSize({ width: 600, height: 800 });
  await expect(unfolded).toBeVisible();
  words = await box(text(page));
  expect((await box(list(page))).y + (await box(list(page))).height).toBeLessThan(words.y);
});

test("a flag is marked, shown in the middle of the window, and settled for good", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  // Taking the lock is the first thing an edit does, and a save is a PATCH.
  const writes: string[] = [];
  page.on("request", (r) => { if (r.method() !== "GET" && /piece_sections|acquire_lock/.test(r.url())) writes.push(`${r.method()} ${r.url()}`); });
  await openPiece(page, "Flags", flagged);
  const before = await text(page).textContent();
  const checks = page.getByRole("region", { name: "Checks" });
  await expect(page.locator(".flag-mark.fact")).toHaveCount(2);
  await expect(page.locator(".flag-mark.prose")).toHaveCount(1);
  await expect(page.locator(".flag-mark.fact").first()).toHaveAttribute("title", "Facts: No source says this.");
  await checks.getByRole("button", { name: "Show in text" }).first().click();
  const shown = page.locator(".flag-mark.shown");
  await expect(shown).toHaveText("Paragraph 20. A plan does not fail in the model.");
  const at = await box(shown);
  expect(Math.abs(at.y + at.height / 2 - 400)).toBeLessThan(60);
  await expectNoSeriousA11yIssues(page);
  // Looking is not an edit.
  expect(await text(page).textContent()).toBe(before);
  expect(writes).toEqual([]);

  // Ignored: gone from the text, the card and the count, also after a reload.
  const saved = page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().includes("piece_sections"));
  await checks.getByRole("button", { name: "Ignore" }).first().click();
  await expect(checks.getByRole("button", { name: "! Facts · 1" })).toBeVisible();
  await expect(page.locator(".flag-mark.fact")).toHaveCount(1);
  await expect(checks.getByText("1 ignored")).toBeVisible();
  expect((await saved).ok()).toBe(true);
  await page.reload();
  await expect(checks.getByRole("button", { name: "! Facts · 1" })).toBeVisible();
  await expect(page.getByRole("button", { name: "2 to look at ↓" })).toBeVisible();
  await checks.getByRole("button", { name: "Show again" }).click();
  await expect(checks.getByRole("button", { name: "! Facts · 2" })).toBeVisible();

  // Accepted: the new words are in the text, and the checks are out of date.
  await checks.getByRole("button", { name: /Reads well/ }).click();
  await checks.getByRole("button", { name: "Accept" }).click();
  await expect(text(page)).toContainText("Paragraph 3. A plan does not fail in the model, because the model is right. It fails");
  await expect(checks.getByRole("button", { name: "Reads well · out of date" })).toBeVisible();
  await expect(checks.getByRole("button", { name: "! Facts · 2 · out of date" })).toBeVisible();
});

test("Undo and Redo after Accept bring the grammar suggestion back and settle it again", async ({ page }) => {
  // The answer of the AI. The saved result is there from the start, as the function would leave it.
  await page.route("**/functions/v1/ai", (route) => route.fulfill({
    headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" },
    json: { suggestions: [{ original: "Paragraph 4. A plan does not fail", replacement: "Paragraph 4. A plan does not fail at once", reason: "Shorter." }] },
  }));
  await openPiece(page, "Undo", { points, grammar_check: { ...ran, found: 1 } });
  const checks = page.getByRole("region", { name: "Checks" });
  await checks.getByRole("button", { name: "Grammar · run again" }).click();
  await checks.getByRole("button", { name: "Run again", exact: true }).click();
  await expect(checks.getByRole("button", { name: /^! Grammar · 1/ })).toBeVisible();
  await checks.getByRole("button", { name: "Accept" }).click();
  await expect(text(page)).toContainText("Paragraph 4. A plan does not fail at once in the model");
  await expect(checks.getByRole("button", { name: "Grammar · out of date" })).toBeVisible();
  await expect(page.locator(".flag-mark.grammar")).toHaveCount(0);
  await page.getByRole("button", { name: /^Undo/ }).click();
  await expect(text(page)).toContainText("Paragraph 4. A plan does not fail in the model");
  await expect(checks.getByRole("button", { name: /^! Grammar · 1/ })).toBeVisible();
  await expect(page.locator(".flag-mark.grammar")).toHaveCount(1);
  await page.getByRole("button", { name: /^Redo/ }).click();
  await expect(checks.getByRole("button", { name: "Grammar · out of date" })).toBeVisible();
  await expect(page.locator(".flag-mark.grammar")).toHaveCount(0);
});

test("the list, the menu, the tabs and the checks work with the keyboard, with no serious accessibility problem", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openPiece(page, "Keyboard", flagged);
  await expectNoSeriousA11yIssues(page);
  const tab = (name: RegExp) => page.getByRole("tab", { name });
  await tab(/Points/).focus();
  await page.keyboard.press("ArrowRight");
  await expect(tab(/Research/)).toBeFocused();
  await expect(tab(/Research/)).toHaveAttribute("aria-selected", "true");
  // "›" on the strip closes the panel, unfolds the list, and keeps the focus.
  const fold = page.getByRole("button", { name: "Section list" });
  await fold.focus();
  await page.keyboard.press("Enter");
  await expect(panel(page)).toBeHidden();
  await expect(fold).toBeFocused();
  await expectNoSeriousA11yIssues(page);
  await page.getByRole("button", { name: "More actions", exact: true }).last().focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Copy this section" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "Copy entire draft" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeHidden();
  const facts = page.getByRole("button", { name: /! Facts/ });
  await facts.focus();
  await page.keyboard.press("Space");
  await expect(facts).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: /! Reads well/ })).toBeFocused();
  await list(page).getByRole("button", { name: /What to do about it/ }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Section heading (H2)")).toHaveValue("What to do about it");
  await expect(page.getByRole("group", { name: "Section 2" })).toBeVisible();
  // A section that is not prepared, too.
  await list(page).getByRole("button", { name: /Where to start/ }).press("Enter");
  await expect(page.getByText("This section is not prepared")).toBeVisible();
  await expectNoSeriousA11yIssues(page);
});
