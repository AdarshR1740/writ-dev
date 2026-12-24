// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "../test/render";
import { LONG_FORM, presetFor, type Recipe } from "../lib/recipes";
import { RecipeEditor } from "./RecipeEditor";

afterEach(cleanup);

it("has no settings for the steps that were removed from the outline, and keeps the scope's conversation (criterion 54)", () => {
  render(<RecipeEditor initial={LONG_FORM} editable onSave={async () => {}} />);
  expect(screen.getAllByRole("group").map((g) => g.querySelector("legend")!.textContent)).not.toContain("Analysis");
  expect(screen.queryByLabelText("SEO/GEO check on the outline")).toBeNull();
  expect(screen.getAllByLabelText("AI suggestions in a conversation")).toHaveLength(1);
});

describe("RecipeEditor and beats", () => {
  it("switches off what cannot go with beats, fills in the names, and stores nothing until Save", async () => {
    const onSave = vi.fn(async (_r: Recipe) => {});
    render(<RecipeEditor initial={LONG_FORM} editable onSave={onSave} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Outline" }), { target: { value: "beats" } });
    expect(onSave).not.toHaveBeenCalled();
    expect((screen.getByLabelText(/Beat names/) as HTMLTextAreaElement).value).toBe("Hook\nPoint\nProof\nClose");
    fireEvent.click(screen.getByRole("button", { name: /Save/ }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const saved = onSave.mock.calls[0][0];
    expect(saved.outline.mode).toBe("beats");
    expect([saved.sections.research, saved.sections.brief]).toEqual([false, false]);
    expect(saved.research).toEqual(LONG_FORM.research);
  });

  it("cannot be saved without a beat name", () => {
    render(<RecipeEditor initial={LONG_FORM} editable onSave={async () => {}} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Outline" }), { target: { value: "beats" } });
    fireEvent.change(screen.getByLabelText(/Beat names/), { target: { value: "" } });
    expect(screen.getByText("Beats need at least one name.")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Save/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("the short-form base gives the LinkedIn post defaults", async () => {
    const onSave = vi.fn(async (_r: Recipe) => {});
    render(<RecipeEditor initial={LONG_FORM} editable onSave={onSave} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Start from a base" }), { target: { value: "short_form" } });
    expect(screen.getByRole("option", { name: "Short-form (single section, planned in beats)" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Save/ }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(presetFor("tl_linkedin")));
  });
});
