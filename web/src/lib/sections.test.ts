import { describe, expect, it } from "vitest";
import { DOC_SECTIONS, FORMAT_PROMPT, FORMAT_TEMPLATES, formatMaterial, writeLikePrompt } from "./sections";

describe("setup sections", () => {
  it("has one section per kind and one path per section", () => {
    expect(new Set(DOC_SECTIONS.map((s) => s.kind)).size).toBe(DOC_SECTIONS.length);
    expect(new Set(DOC_SECTIONS.map((s) => s.path)).size).toBe(DOC_SECTIONS.length);
  });
  it("gives every section a title, a prompt that ends with the output rules, and material copy", () => {
    for (const s of DOC_SECTIONS) {
      expect(s.title).not.toBe("");
      expect(s.methods.length).toBeGreaterThan(0);
      expect(s.prompt).toContain("OUTPUT RULES");
      expect(s.material.title).not.toBe("");
      expect(s.material.nameExample).not.toBe("");
    }
  });
  it("marks the ICP, positioning and core voice as required", () => {
    const required = DOC_SECTIONS.filter((s) => s.required).map((s) => s.kind).sort();
    expect(required).toEqual(["core_voice", "icp", "positioning"]);
  });
});

describe("format templates", () => {
  it("has unique keys and a name and description for each", () => {
    expect(new Set(FORMAT_TEMPLATES.map((f) => f.key)).size).toBe(FORMAT_TEMPLATES.length);
    for (const f of FORMAT_TEMPLATES) {
      expect(f.name).not.toBe("");
      expect(f.description).not.toBe("");
    }
  });
  it("names the format in its prompt and in its material copy", () => {
    expect(FORMAT_PROMPT("Case study")).toContain('"Case study"');
    expect(formatMaterial("Case study").title).toBe("Add your best Case study examples");
  });
});

describe("writeLikePrompt", () => {
  const voice = { name: "Priya", role: "CEO", profile: "  - Opens with the claim.  " };
  it("names the person with their role and trims the profile", () => {
    const p = writeLikePrompt(voice);
    expect(p).toContain("sounds like Priya (CEO) wrote it");
    expect(p).toContain("HOW PRIYA WRITES\n- Opens with the claim.\n");
  });
  it("leaves the role out when it is blank", () => {
    expect(writeLikePrompt({ ...voice, role: "   " })).toContain("sounds like Priya wrote it");
  });
});
