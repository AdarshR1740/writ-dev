import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BASES, LONG_FORM, normalise, presetFor, stagesFor, validate, withBeats } from "./recipes";

const TEMPLATES = [
  "tl_blog", "tl_linkedin", "longform_blog", "promo_social", "short_social", "case_study",
  "instagram_caption", "instagram_carousel", "linkedin_carousel", "x_thread", "short_video_script", "video_script",
  "newsletter", "webinar_outline", null,
];

describe("recipes", () => {
  it("every preset passes its own dependency rules", () => {
    for (const key of TEMPLATES) expect(validate(presetFor(key)), String(key)).toEqual([]);
    for (const b of Object.values(BASES)) expect(validate(b.recipe)).toEqual([]);
  });

  it("matches the database default", () => {
    // The newest migration that defines default_recipe() is the one in force.
    const dir = new URL("../../../supabase/migrations/", import.meta.url);
    const latest = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()
      .filter((f) => /function public\.default_recipe\(\)/.test(readFileSync(new URL(f, dir), "utf8"))).pop();
    const sql = readFileSync(new URL(latest!, dir), "utf8");
    const json = sql.match(/select '(\{"base":"long_form".*?\})'::jsonb/s)?.[1];
    expect(json, "default_recipe() not found").toBeTruthy();
    expect(JSON.parse(json!)).toEqual(LONG_FORM);
  });

  it("enforces dependencies", () => {
    const r = presetFor("tl_linkedin");
    r.research.enabled = false;
    r.analysis.enabled = true;
    r.checks.seo = true;
    r.brief.keyword = false;
    const paths = validate(r).map((i) => i.path);
    expect(paths).toEqual(expect.arrayContaining(["analysis.enabled", "checks.seo", "checks.fact"]));
  });

  it("skips stages a recipe switches off", () => {
    expect(stagesFor(LONG_FORM)).toEqual(["contract", "research", "outline", "writing", "done"]);
    expect(stagesFor({ ...presetFor("tl_linkedin"), contract: { mode: "off", ai_thread: false }, outline: { mode: "off", template: [], ai_thread: false, seo_geo_check: false } })).toEqual(["research", "writing", "done"]);
    expect(stagesFor(presetFor("tl_linkedin"))).toEqual(["contract", "research", "outline", "writing", "done"]);
  });

  it("fills gaps in older saved recipes from the base preset", () => {
    const r = normalise({ base: "short_form", checks: { grammar: false } });
    expect(r.checks.grammar).toBe(false);
    expect(r.checks.fact).toBe(true);
    expect(r.checks.prose).toBe(true);
    expect(r.outline.mode).toBe("off");
    expect(r.image_prompts.enabled).toBe(false);
  });

  it("the four post formats have a full scope and beats, without the blog-only steps", () => {
    const research = { enabled: true, web_search: true, max_searches: 3, serp: false, cards: true, library: true, manual: true, review: true };
    const own = {
      tl_linkedin: { research, offer: false, images: false },
      instagram_caption: { research: { ...research, web_search: false, library: false }, offer: false, images: true },
      short_social: { research: { ...research, web_search: false, library: false, manual: false }, offer: false, images: false },
      promo_social: { research: { ...research, web_search: false, cards: false, library: false }, offer: true, images: false },
    };
    for (const [key, o] of Object.entries(own)) {
      const r = presetFor(key);
      expect(r.contract, key).toEqual({ mode: "full", ai_thread: true });
      expect(r.outline, key).toEqual({ mode: "beats", template: ["Hook", "Point", "Proof", "Close"], ai_thread: false, seo_geo_check: false });
      expect(r.analysis.enabled || r.sections.research || r.sections.brief, key).toBe(false);
      expect(r.checks, key).toEqual({ grammar: true, fact: true, prose: true, contract: true, seo: false, geo: false, customer_approval: false });
      // What each format had before stays.
      expect(r.research, key).toEqual(o.research);
      expect(r.brief, key).toEqual({ keyword: false, goal: true, audience: false, customer: false, offer: o.offer });
      expect(r.image_prompts.enabled, key).toBe(o.images);
    }
  });

  it("no other preset uses beats, and the newsletter keeps its lite scope and brief", () => {
    const beats = TEMPLATES.filter((k) => presetFor(k).outline.mode === "beats");
    expect(beats).toEqual(["tl_linkedin", "promo_social", "short_social", "instagram_caption"]);
    expect(presetFor("newsletter").contract.mode).toBe("lite");
    expect(presetFor("newsletter").sections.brief).toBe(true);
    expect(presetFor("x_thread").contract.mode).toBe("lite");
  });

  it("choosing beats switches off what cannot go with them, and keeps the rest", () => {
    const r = withBeats(LONG_FORM);
    expect(validate(r)).toEqual([]);
    expect(r.outline.template).toEqual(["Hook", "Point", "Proof", "Close"]);
    expect(r.research).toEqual(LONG_FORM.research);
    expect(withBeats({ ...LONG_FORM, outline: { ...LONG_FORM.outline, template: ["Open"] } }).outline.template).toEqual(["Open"]);
  });

  it("says why beats cannot be saved", () => {
    const r = withBeats(LONG_FORM);
    r.analysis.enabled = true;
    r.sections = { ...r.sections, research: true, brief: true };
    r.outline.template = [" "];
    expect(validate(r).map((i) => i.message)).toEqual([
      "Beats need at least one name.", "Beats can't be used with a benchmark.", "Beats can't be used with section research.",
      "The beats replace the bullet brief. Turn the brief off.",
    ]);
  });

  it("a format's beats keep the limits of a post", () => {
    const messages = (template: string[]) => validate({ ...withBeats(LONG_FORM), outline: { ...withBeats(LONG_FORM).outline, template } }).map((i) => i.message);
    expect(messages(Array.from({ length: 9 }, (_, i) => `B${i}`))).toEqual(["A post can have at most 8 beats."]);
    expect(messages(["n".repeat(61)])).toEqual(["A beat name can have at most 60 characters."]);
  });

  it("instagram_caption enables image_prompts and other presets disable it", () => {
    expect(presetFor("instagram_caption").image_prompts.enabled).toBe(true);
    for (const key of TEMPLATES) {
      if (key !== "instagram_caption") {
        expect(presetFor(key).image_prompts.enabled, String(key)).toBe(false);
      }
    }
  });

  it("the Reads well check is off only where short lines are normal", () => {
    const off = TEMPLATES.filter((k) => !presetFor(k).checks.prose);
    expect(off).toEqual(["instagram_carousel", "linkedin_carousel", "x_thread", "short_video_script", "video_script", "webinar_outline"]);
  });

  it("every template in the picker has a preset of its own", async () => {
    const { FORMAT_TEMPLATES } = await import("./sections");
    for (const t of FORMAT_TEMPLATES) expect(TEMPLATES).toContain(t.key);
  });

  it("presets don't share objects", () => {
    const a = presetFor("tl_linkedin");
    a.checks.grammar = false;
    expect(presetFor("tl_linkedin").checks.grammar).toBe(true);
  });
});
