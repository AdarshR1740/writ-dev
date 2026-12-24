// Golden prompts: for each writing task, the exact system and user text sent to the model, saved in ai/golden/<task>.json.
// A refactor must not change them. After a deliberate prompt change, refresh the files with:
//   UPDATE_GOLDEN=1 deno test --allow-env --allow-net=127.0.0.1,192.0.2.1 --allow-read=supabase/functions --allow-write=supabase/functions/ai/golden supabase/functions/ai/prompts.golden.test.ts
import assert from "node:assert/strict";
import { call, COMPANY, jsonResponse, loadHandler, PIECE, post, SECTION, signIn, stubPublicNet, useFakeDb, USER } from "../_shared/test-harness.ts";
import { world, writeOf, type WorldOptions } from "../_shared/test-world.ts";

const handler = await loadHandler(new URL("./index.ts", import.meta.url).href);
const GOLDEN = new URL("./golden/", import.meta.url);
const update = Deno.env.get("UPDATE_GOLDEN") === "1";

const POINTS = { titles: [], points: [{ point: "Weekly beats monthly", direction: "Show the stock-out drop", evidence: "18% fewer stock-outs", refs: [], sub_section: "" }], extra_sub_sections: [], thin: [], prepared_at: "2026-03-01T00:00:00Z" };
// Every step switched on, so each task reaches its model call.
const RECIPE = {
  research: { enabled: true, web_search: true, manual: true, library: true, serp: true, max_searches: 6 },
  sections: { research: true, brief: true },
  outline: { mode: "free", ai_thread: true, seo_geo_check: true },
  contract: { mode: "full", ai_thread: true },
  analysis: { enabled: true },
  checks: { grammar: true, fact: true, seo: true, geo: true, contract: true },
  writing: { ai_draft: true },
  signoff: { learn: true },
};
const CHECKS = { checks: [{ check: "kw_title", label: "Keyword in title", area: "seo", status: "improve", fix: "Add the keyword", evidence: "Missing", ignored: false }] };
const ANALYSIS = {
  item_ids: [], point_ids: [null, null], alignment: { verdict: "gaps", summary: "Two points are thin." },
  gaps: [{ text: "No evidence for point 2", points: [2], items: [] }], drift: [], contract_suggestions: [],
};
const ROWS = [{
  id: SECTION, piece_id: PIECE, company_id: COMPANY, position: 1, level: 2, depth: "standard", heading: "Why weekly", purpose: "the case for weekly",
  expectation_ids: [], status: "writing", content: "Weekly planning cut stock-outs by 18%. Teams reorder faster.", ai_draft: "Weekly planning cut stock-outs by 18%.",
  structure: [{ type: "answer", note: "Short answer" }], brief: null, points: null, content_rev: 1,
}];
/** Several-row questions about sections get one row; a single-section lookup falls back to the world's section. */
const sectionRows = (q: Parameters<typeof writeOf>[0]) => (writeOf(q) || q.single ? undefined : { data: ROWS });
const TABLES = { piece_sections: sectionRows };
const PIECE_STATE = { recipe: RECIPE, analysis: ANALYSIS, seo_geo_outline: CHECKS, seo_geo_final: CHECKS, final_text: "Weekly planning cut stock-outs by 18%." };
const IN_OUTLINE: WorldOptions = { piece: { ...PIECE_STATE, stage: "outline" }, tables: TABLES };
const WRITTEN: WorldOptions = {
  piece: { ...PIECE_STATE, stage: "writing" },
  tables: TABLES,
  section: { status: "writing", content: "Weekly planning cut stock-outs by 18%. Teams reorder faster.", points: POINTS, brief: [{ text: "Say why weekly", refs: [] }] },
};
/** A section with a saved content plan, and a main heading that has a sub-heading: neither gets the rules for a section with no plan. */
const PLANNED: WorldOptions = { ...WRITTEN, section: { ...WRITTEN.section, structure: [{ type: "answer", note: "Short answer" }, { type: "table", note: "Weekly against monthly" }] } };
const PARENT: WorldOptions = {
  ...WRITTEN,
  tables: { piece_sections: (q) => (writeOf(q) || q.single ? undefined : { data: [...ROWS, { ...ROWS[0], id: "s2", position: 2, level: 3, heading: "Fewer stock-outs", purpose: "the first gain" }] }) },
};
/** A format with no outline (a LinkedIn article): the piece is one section, so its headings start at H2. */
const ONE_SECTION: WorldOptions = { ...WRITTEN, piece: { ...WRITTEN.piece, recipe: { ...RECIPE, outline: { mode: "off" } } } };

/** A post planned in beats: one section, no headings, its beats sent by name. */
const BEATS = [{ type: "beat", name: "Hook", note: "The audit that took 3 weeks" }, { type: "beat", name: "Close", note: "Ask how others plan" }];
const beatsRecipe = { ...RECIPE, outline: { mode: "beats", template: ["Hook", "Close"] }, sections: { research: false, brief: false }, analysis: { enabled: false } };
const beatsRows = (q: Parameters<typeof writeOf>[0]) => (writeOf(q) || q.single ? undefined : { data: [{ ...ROWS[0], structure: BEATS }] });
const POST_PIECE = (stage: string): WorldOptions => ({
  piece: { ...PIECE_STATE, recipe: beatsRecipe, stage }, tables: { piece_sections: beatsRows },
  section: { status: "writing", content: "Weekly planning cut stock-outs by 18%. Teams reorder faster.", structure: BEATS, points: null, brief: null },
});

const base = { piece_id: PIECE, section_id: SECTION };
/** An outline with a sub-heading, and one scope point that no section covers. */
const ALIGNMENT: WorldOptions = {
  piece: { ...PIECE_STATE, stage: "outline", goal: "Book planning demos", audience_notes: "Operations leads at retailers" },
  rpc: { outline_basis: { data: { outline: "o1", scope: "s1" } } },
  tables: {
    piece_contracts: { core_question: "Why plan demand weekly?", expectations: [{ id: "e1", text: "What waiting a month costs" }, { id: "e2", text: "Who should own the weekly plan" }] },
    piece_sections: [
      { id: SECTION, position: 1, level: 2, heading: "Why monthly plans fail", purpose: "Shows the reader what a month of waiting costs them", expectation_ids: ["e1"] },
      { id: "s2", position: 2, level: 3, heading: "Late orders", purpose: "", expectation_ids: [] },
      { id: "s3", position: 3, level: 2, heading: "Run a weekly cycle", purpose: "Lets the reader copy the cycle", expectation_ids: [] },
    ],
  },
};
/** The Outline step with one approved finding and one search finding. The piece also has an old benchmark, which must not be sent. */
const outlineWorld = (outline: Record<string, unknown>, sections: unknown = undefined): WorldOptions => ({
  ...IN_OUTLINE, section: WRITTEN.section, piece: { ...IN_OUTLINE.piece, recipe: { ...RECIPE, outline } },
  tables: {
    piece_sections: (q) => (writeOf(q) || q.single ? undefined : { data: sections ?? ROWS }),
    research_items: [
      { id: "r1", statement: "Weekly planning cut stock-outs by 18%.", quote: "", source_type: "study", secondary: false, sources: { title: "Retail Ops 2026", url: "https://example.com/a" } },
      { id: "r2", statement: "Ranking pages skip who owns the plan.", quote: "", source_type: "serp", secondary: false, sources: null },
    ],
  },
});
const CASE_STUDY = { mode: "fixed", template: ["The customer", "The problem", "The result"] };
const CASES: [string, Record<string, unknown>, WorldOptions][] = [
  ["alignment_check", { piece_id: PIECE }, ALIGNMENT],
  ["analysis", { piece_id: PIECE }, WRITTEN],
  ["analysis_fix", { piece_id: PIECE, check: "tone", where: "Weekly planning", text: "Weekly planning cut stock-outs by 18%." }, IN_OUTLINE],
  ["analysis_verify", { piece_id: PIECE, check: "tone", original: "Weekly planning cut stock-outs.", replacement: "Weekly planning cut stock-outs by 18%." }, IN_OUTLINE],
  ["seo_geo_check", { piece_id: PIECE, scope: "final" }, WRITTEN],
  ["seo_geo_check_section", { ...base, scope: "section" }, { ...IN_OUTLINE, section: WRITTEN.section}],
  ["seo_fix_outline", { ...base, scope: "outline" }, { ...IN_OUTLINE, section: WRITTEN.section }],
  ["seo_fix_final", { ...base, scope: "final", text: "Weekly planning cut stock-outs by 18%." }, WRITTEN],
  ["seo_geo_verify", { ...base, original: "Weekly planning cut stock-outs.", replacement: "Weekly planning cut stock-outs by 18%." }, { ...IN_OUTLINE, section: WRITTEN.section}],
  ["outline_suggest", { piece_id: PIECE }, outlineWorld(RECIPE.outline)],
  ["outline_suggest_template", { piece_id: PIECE }, outlineWorld(CASE_STUDY)],
  ["outline_build", { piece_id: PIECE }, outlineWorld(RECIPE.outline)],
  ["outline_build_template", { piece_id: PIECE }, outlineWorld(CASE_STUDY, [])],
  ["outline_structure", { ...base }, { ...IN_OUTLINE, section: WRITTEN.section}],
  ["section_brief", { ...base }, { ...WRITTEN, section: { ...WRITTEN.section, status: "brief" } }],
  ["section_points", { ...base }, WRITTEN],
  ["section_draft", { ...base }, WRITTEN],
  ["section_points_planned", { ...base }, PLANNED],
  ["section_points_parent", { ...base }, PARENT],
  ["section_draft_planned", { ...base }, PLANNED],
  ["section_draft_parent", { ...base }, PARENT],
  ["section_draft_single", { ...base }, ONE_SECTION],
  ["section_revise_single", { ...base, feedback: "Make it shorter", text: "Weekly planning cut stock-outs by 18%." }, ONE_SECTION],
  ["beats_suggest", { piece_id: PIECE }, POST_PIECE("outline")],
  ["contract_suggest_post", { piece_id: PIECE }, { ...POST_PIECE("contract"), tables: { piece_sections: beatsRows, threads: () => ({ data: { id: "thread-1" } }), thread_messages: () => ({ data: [] }) } }],
  ["section_draft_beats", { ...base }, POST_PIECE("writing")],
  ["section_revise_beats", { ...base, feedback: "Make it shorter", text: "Weekly planning cut stock-outs by 18%." }, POST_PIECE("writing")],
  ["fact_check_beats", { ...base }, POST_PIECE("writing")],
  ["section_revise", { ...base, feedback: "Make it shorter", text: "Weekly planning cut stock-outs by 18%." }, WRITTEN],
  ["section_voice", { ...base, text: "Weekly planning cut stock-outs by 18%.", voice_id: "00000000-0000-4000-8000-0000000000a1" }, { ...WRITTEN, tables: { ...TABLES, leader_voices: () => ({ data: { name: "Priya", role: "COO", profile: "Short, direct, numbers first." } }) } }],
  ["image_prompts", { piece_id: PIECE }, WRITTEN],
  ["grammar_check", { ...base }, WRITTEN],
  ["fact_check", { ...base }, WRITTEN],
  ["prose_check", { ...base }, WRITTEN],
  ["contract_check", { piece_id: PIECE }, WRITTEN],
  ["learn_voice", { company_id: COMPANY, piece_id: PIECE, text: "We moved to weekly planning. It worked." }, WRITTEN],
  ["repurpose_plan", { plan_id: "00000000-0000-4000-8000-0000000000a1" }, { ...WRITTEN, tables: { ...TABLES, repurpose_plans: () => ({ data: { id: "00000000-0000-4000-8000-0000000000a1", company_id: COMPANY, status: "draft", target_format_id: "fmt-1", source_piece_ids: [PIECE], notes: "Make it a post" } }), formats: () => ({ data: { name: "LinkedIn post", description: "Short", recipe: RECIPE } }) } }],
];

const COMPANY_RULES_WIN = new Set(["outline_suggest", "outline_suggest_template", "outline_build", "outline_build_template", "outline_structure", "section_draft", "section_draft_planned", "section_draft_parent", "section_draft_single", "section_revise", "section_revise_single", "beats_suggest", "section_draft_beats", "section_revise_beats", "prose_check", "image_prompts"]);

for (const [name, extra, opts] of CASES) {
  const task = name.replace(/_(section|outline|final|single|beats|post|template|planned|parent)$/, "");
  Deno.test(`ai prompt: ${name} sends the same text to the model`, async () => {
    signIn(USER);
    const w = await world({ provider: "openai", ...opts });
    useFakeDb(w.answer, w.rpc);
    const net = stubPublicNet(() => jsonResponse({}, 500));
    try {
      await call(handler, post({ task, ...extra }));
    } finally {
      net.restore();
    }
    const sent = net.calls.filter((c) => /api\.openai\.com/.test(c.url)).map((c) => JSON.parse(String(c.init?.body ?? "{}")));
    assert.ok(sent.length > 0, `${name}: no model call was made`);
    const text = JSON.stringify(sent, null, 1);
    // Every task that is given the company's own rules is also told that they win.
    assert.equal(text.includes("THE COMPANY'S RULES COME FIRST"), COMPANY_RULES_WIN.has(name), `${name}: the company's rules`);
    const file = new URL(`${name}.json`, GOLDEN);
    if (update) {
      await Deno.mkdir(GOLDEN, { recursive: true });
      await Deno.writeTextFile(file, text + "\n");
      return;
    }
    assert.equal(text + "\n", await Deno.readTextFile(file), `${name}: the prompt changed`);
  });
}

// The outline tasks plan headings, so they are given the company's voice rules as well as its format profile.
for (const task of ["outline_suggest", "outline_build", "outline_structure"]) {
  Deno.test(`ai prompt: ${task} receives the company's voice rules`, async () => {
    signIn(USER);
    const w = await world({ provider: "openai", ...IN_OUTLINE, section: WRITTEN.section, tables: { ...TABLES, voice_memory: () => ({ data: [{ rule: "Frame sub-headings as direct questions." }] }) } });
    useFakeDb(w.answer, w.rpc);
    const net = stubPublicNet(() => jsonResponse({}, 500));
    try {
      await call(handler, post({ task, piece_id: PIECE }));
    } finally {
      net.restore();
    }
    const sent = net.calls.filter((c) => /api\.openai\.com/.test(c.url)).map((c) => String(c.init?.body ?? "")).join("");
    assert.match(sent, /<voice_memory>.*Frame sub-headings as direct questions/);
  });
}

Deno.test("ai prompt: a post is planned and written from its beats, with no headings and 1 to 3 scope points", async () => {
  const golden = (n: string) => Deno.readTextFile(new URL(`${n}.json`, GOLDEN));
  assert.match(await golden("contract_suggest_post"), /Propose 1 to 3 points/);
  for (const n of ["section_draft_beats", "section_revise_beats", "fact_check_beats"]) {
    const sent = await golden(n);
    assert.match(sent, /Beats, in order:\\n- Hook: The audit that took 3 weeks/, n);
    assert.match(sent, /<approved_research>/, n);
    assert.doesNotMatch(sent, /<section_research>\\n/, n);
  }
  for (const n of ["section_draft_beats", "section_revise_beats"]) assert.match(await golden(n), /Write no headings at all/, n);
  assert.match(await golden("beats_suggest"), /<beats>\\n1\. Hook: The audit that took 3 weeks/);
});

Deno.test("ai prompt: the outline prompts ask for direction only, and get search findings as background (criteria 40 to 42)", async () => {
  for (const n of ["outline_suggest", "outline_suggest_template", "outline_build", "outline_build_template"]) {
    const sent = await Deno.readTextFile(new URL(`${n}.json`, GOLDEN));
    assert.match(sent, /<search_background>\\n- Ranking pages skip who owns the plan\.\\n<\/search_background>/, n);
    assert.doesNotMatch(sent, /\(serp\)/, n);
    assert.match(sent, /never a list of sections to copy, and never a rule to follow/i, n);
    assert.doesNotMatch(sent, /<analysis>|benchmark|depth/i, n);
    assert.match(sent, /Never plan the form/, n);
    assert.match(sent, /every contract expectation is served/, n);
    assert.match(sent, /usually 4 to 8/, n);
  }
  assert.match(await Deno.readTextFile(new URL("outline_build_template.json", GOLDEN)), /<headings>\\n1\. The customer\\n2\. The problem\\n3\. The result/);
});

Deno.test("ai prompt: only a section with no content plan chooses its own form, and has no parts to group its points by (criteria 43 to 46)", async () => {
  const golden = (n: string) => Deno.readTextFile(new URL(`${n}.json`, GOLDEN));
  assert.match(await golden("section_draft"), /This section has no planned structure, so you choose its form/);
  for (const n of ["section_draft_planned", "section_draft_parent", "section_draft_single", "section_draft_beats"]) assert.doesNotMatch(await golden(n), /you choose its form/, n);
  const points = await golden("section_points");
  assert.match(points, /NO PLANNED SUB-SECTIONS/);
  assert.doesNotMatch(points, /"sub_section": \{|"extra_sub_sections": \{/);
  for (const n of ["section_points_planned", "section_points_parent"]) {
    assert.doesNotMatch(await golden(n), /NO PLANNED SUB-SECTIONS/, n);
    assert.match(await golden(n), /"extra_sub_sections": \{/, n);
  }
});
