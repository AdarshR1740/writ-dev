import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yIssues, pieceAtOutline, saveAlignment, signIn } from "./helpers";

// What only a real browser can show on the Outline page: dragging with the mouse, and the bar that stays on screen.

const headings = (page: Page) => page.locator(".outline-row span.outline-heading");

/** Drags a row by its handle to a place in another row, given as a part of that row's height. */
async function drag(page: Page, from: string, to: string, part: number) {
  const row = (name: string) => page.locator(".outline-row", { hasText: name });
  const grip = (await row(from).locator(".scope-grip").boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  const box = (await row(to).boundingBox())!;
  const y = box.y + box.height * part;
  // Small steps, as a hand makes: the browser starts a drag only after the mouse has moved.
  await page.mouse.move(box.x + 60, (grip.y + y) / 2, { steps: 5 });
  await page.mouse.move(box.x + 60, y, { steps: 5 });
  await page.mouse.up();
}

test("a section is dragged with its sub-headings, and the new order is saved", async ({ page }) => {
  // Every row in view: in a low window the last one is under the bar that stays on screen, and the mouse would be over the bar.
  await page.setViewportSize({ width: 1280, height: 1000 });
  const id = await pieceAtOutline("Drag test", ["Explain the cause"], [
    { heading: "Alpha" }, { heading: "Alpha detail", level: 3 }, { heading: "Beta" }, { heading: "Gamma" },
  ]);
  await signIn(page);
  await page.goto(`/pieces/${id}`);
  await expect(headings(page)).toHaveText(["Alpha", "Alpha detail", "Beta", "Gamma"]);
  await drag(page, "Beta", "Gamma", 0.8);
  await expect(headings(page)).toHaveText(["Alpha", "Alpha detail", "Gamma", "Beta"]);
  const alpha = page.locator(".outline-row", { hasText: "Alpha" }).first();
  await expect(alpha).toBeVisible();
  await drag(page, "Gamma", "Beta", 0.8);
  await expect(headings(page)).toHaveText(["Alpha", "Alpha detail", "Beta", "Gamma"]);
  // The section with the sub-heading goes past Beta as one.
  const grip = (await alpha.locator(".scope-grip").boundingBox())!;
  const beta = (await page.locator(".outline-row", { hasText: "Beta" }).boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(beta.x + 60, beta.y + beta.height * 0.8, { steps: 10 });
  await page.mouse.up();
  await expect(headings(page)).toHaveText(["Beta", "Alpha", "Alpha detail", "Gamma"]);
  await expect(page.getByText("· Saved")).toBeVisible();
  await page.reload();
  await expect(headings(page)).toHaveText(["Beta", "Alpha", "Alpha detail", "Gamma"]);
});

test("the bar with the coverage and Confirm stays on screen in a long outline, and covers no row", async ({ page }) => {
  const id = await pieceAtOutline("Long outline", ["Explain the cause", "Name the fix"], Array.from({ length: 12 }, (_, i) => ({
    heading: `Section heading number ${i + 1}`, purpose: "Helps the reader judge whether this is worth the time it takes.", points: i === 0 ? [1] : [],
  })));
  await signIn(page);
  await page.goto(`/pieces/${id}`);
  const bar = page.getByRole("button", { name: "Confirm outline" });
  await expect(bar).toBeInViewport({ ratio: 1 });
  await page.locator(".outline-row").last().scrollIntoViewIfNeeded();
  await expect(bar).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "+ Add section" }).scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "+ Add section" }).click({ trial: true });
  await page.getByRole("button", { name: /1 of 2 points covered/ }).click();
  await expect(page.getByText("Points from your scope")).toBeInViewport();
  await page.getByRole("button", { name: /Add to a section/ }).click();
  await page.getByRole("menuitem", { name: "3. Section heading number 3" }).click();
  await expect(page.getByRole("button", { name: /All 2 points covered/ })).toBeVisible();
  await expectNoSeriousA11yIssues(page);
});

test("a click on another row closes the open one and opens that row", async ({ page }) => {
  const id = await pieceAtOutline("Edit test", ["Explain the cause"], [{ heading: "First", purpose: "Leads in", points: [1] }, { heading: "Second", purpose: "Goes on" }]);
  await signIn(page);
  await page.goto(`/pieces/${id}`);
  await page.getByText("Leads in").click();
  await expect(page.getByLabel("Section 1 direction")).toBeFocused();
  await expectNoSeriousA11yIssues(page);
  await page.getByText("Goes on").click();
  await expect(page.getByLabel("Section 2 direction")).toBeFocused();
  await expect(page.getByLabel("Section 1 direction")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Section 2 heading")).toBeFocused();
});

test("a scope point as long as a sentence does not make the page wider than the window", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  const long = "How to tell whether the content on the landing pages delivers what the advert promises, before the budget goes up and the clicks leave";
  const id = await pieceAtOutline("Long point", [long], [{ heading: "First", purpose: "Leads in", points: [1] }]);
  await signIn(page);
  await page.goto(`/pieces/${id}`);
  const point = page.locator(".outline-point");
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await expect(point).toBeVisible();
  expect(await wide()).toBeLessThanOrEqual(0);
  expect((await point.boundingBox())!.height).toBeLessThan(32);
  // An open row shows the whole point.
  await page.getByText("Leads in").click();
  expect((await point.boundingBox())!.height).toBeGreaterThan(32);
  expect(await wide()).toBeLessThanOrEqual(0);
});

test("the title and keyword are edited in the page header, until the outline is confirmed", async ({ page }) => {
  const id = await pieceAtOutline("Header test", ["Explain the cause"], [{ heading: "First", purpose: "Leads in", points: [1] }]);
  await signIn(page);
  await page.goto(`/pieces/${id}`);
  await page.getByRole("button", { name: "Edit title" }).click();
  await expect(page.getByLabel("Title", { exact: true })).toBeFocused();
  await expectNoSeriousA11yIssues(page);
  await page.keyboard.type("A better title");
  // A click elsewhere saves, and still does what it was for.
  await page.getByText("Leads in").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("A better title");
  await expect(page.getByLabel("Section 1 direction")).toBeFocused();
  await page.getByRole("button", { name: /Edit the keyword/ }).click();
  await page.keyboard.type("planning every week");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: /planning every week/ })).toBeFocused();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("A better title");
  await page.getByRole("button", { name: "Confirm outline" }).click();
  await expect(page.getByRole("button", { name: /Outline/ })).toBeVisible();
  await page.getByRole("button", { name: /3\s*Outline/ }).click();
  await expect(page.getByText("Confirmed", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit title" })).toHaveCount(0);
});

test("the alignment check goes to a section, and is out of date after a change to the outline or the brief", async ({ page }) => {
  const id = await pieceAtOutline("Alignment test", ["Explain the cause"], Array.from({ length: 12 }, (_, i) => ({ heading: `Heading ${i + 1}`, purpose: "Leads on.", points: i ? [] : [1] })));
  await saveAlignment(id, 12);
  await signIn(page);
  await page.goto(`/pieces/${id}`);
  const strip = page.getByRole("region", { name: "Alignment check" });
  await expect(strip.getByText("Mostly matches your idea. 1 thing to look at.")).toBeVisible();
  await expectNoSeriousA11yIssues(page);
  await strip.getByRole("button", { name: "Go to section 12" }).click();
  await expect(page.getByLabel("Section 12 heading")).toBeFocused();
  await expect(page.getByLabel("Section 12 heading")).toBeInViewport({ ratio: 1 });
  // Nothing covers the row: neither the steps above nor the bar below.
  await page.getByLabel("Section 12 heading").click({ trial: true });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Edit title" }).click();
  await page.keyboard.type("Another subject");
  await page.keyboard.press("Enter");
  await expect(strip.getByText("Out of date. The scope or brief changed after this check.")).toBeVisible();
  await page.getByRole("button", { name: "Actions for section 1", exact: true }).click();
  await page.getByRole("menuitem", { name: "Move down" }).click();
  await expect(strip.getByText("Out of date. The outline changed after this check.")).toBeVisible();
  await expectNoSeriousA11yIssues(page);
});
