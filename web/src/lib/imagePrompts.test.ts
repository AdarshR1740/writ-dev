import { describe, expect, it } from "vitest";
import {
  imagePromptsStatus,
  isImagePromptsEnabled,
  isImagePromptsLocked,
  isImagePromptsReadOnly,
} from "./imagePrompts";

describe("image prompts tab availability", () => {
  it("tab shown only when enabled in the recipe", () => {
    expect(isImagePromptsEnabled({ image_prompts: { enabled: true } })).toBe(true);
    expect(isImagePromptsEnabled({ image_prompts: { enabled: false } })).toBe(false);
    expect(isImagePromptsEnabled({} as never)).toBe(false);
    expect(isImagePromptsEnabled(null)).toBe(false);
    expect(isImagePromptsEnabled(undefined)).toBe(false);
  });

  it("locked until a section has text", () => {
    expect(isImagePromptsLocked([])).toBe(true);
    expect(isImagePromptsLocked(null)).toBe(true);
    expect(isImagePromptsLocked(undefined)).toBe(true);
    expect(isImagePromptsLocked([{ content: "" }, { content: "   " }])).toBe(true);
    expect(isImagePromptsLocked([{ content: null as unknown as string }])).toBe(true);

    // Unlocked once at least one section has text
    expect(isImagePromptsLocked([{ content: "A caption for Instagram." }])).toBe(false);
    expect(isImagePromptsLocked([{ content: "" }, { content: "Second section text" }])).toBe(false);
  });

  it("read-only when signed off (stage === 'done')", () => {
    expect(isImagePromptsReadOnly("done")).toBe(true);
    expect(isImagePromptsReadOnly("writing")).toBe(false);
    expect(isImagePromptsReadOnly("contract")).toBe(false);
    expect(isImagePromptsReadOnly("research")).toBe(false);
    expect(isImagePromptsReadOnly("outline")).toBe(false);
  });

  it("combines status correctly", () => {
    const active = imagePromptsStatus(
      { image_prompts: { enabled: true } },
      "writing",
      [{ content: "Caption text here" }],
    );
    expect(active).toEqual({
      enabled: true,
      locked: false,
      readOnly: false,
    });

    const locked = imagePromptsStatus(
      { image_prompts: { enabled: true } },
      "writing",
      [{ content: "" }],
    );
    expect(locked).toEqual({
      enabled: true,
      locked: true,
      readOnly: false,
    });

    const done = imagePromptsStatus(
      { image_prompts: { enabled: true } },
      "done",
      [{ content: "Final caption" }],
    );
    expect(done).toEqual({
      enabled: true,
      locked: false,
      readOnly: true,
    });

    const disabled = imagePromptsStatus(
      { image_prompts: { enabled: false } },
      "writing",
      [{ content: "Some text" }],
    );
    expect(disabled).toEqual({
      enabled: false,
      locked: false,
      readOnly: false,
    });
  });
});
