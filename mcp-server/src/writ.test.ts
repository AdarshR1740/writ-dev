import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FORMAT_PRESETS } from "./format-presets.js";
import {
  addExpertAnswer, getAlignmentInput, getImagePromptInput, saveImagePrompts, getCheckInput, getReviewInput, saveAlignmentCheck, getPiece, getSection,
  saveFinalChecks, saveSectionChecks,
  addFormats, addResearch, completeResearch, confirmOutline, confirmScope, createCompany, getContextDocuments, getResearch, getSetup, reviewResearch,
  saveContextDocument, saveOutline, saveScope, saveSectionDraft, saveSectionPoints, startPiece, useResearch, workflowOf, WritError,
} from "./writ.js";

const ID = "11111111-1111-4111-8111-111111111111";

/** A stand-in for the Supabase client: tables return the given rows, and updates are recorded. */
function fake(section: Record<string, unknown>, recipe: unknown = { writing: { ai_draft: true } }, opts: { conflict?: boolean } = {}) {
  const updates: Record<string, unknown>[] = [];
  const db = {
    from(table: string) {
      const q: Record<string, unknown> = {};
      const chain = () => q;
      Object.assign(q, {
        select: chain, eq: chain,
        maybeSingle: async () => ({ data: table === "piece_sections" ? section : { recipe }, error: null }),
        update: (patch: Record<string, unknown>) => {
          updates.push(patch);
          const first = updates.length === 1;
          const u: Record<string, unknown> = { eq: () => u, select: async () => ({ data: opts.conflict && first ? [] : [{ id: ID }], error: null }) };
          return u;
        },
      });
      return q;
    },
  } as unknown as SupabaseClient;
  return { db, updates };
}

const base = { id: ID, piece_id: "p", heading: "Why it matters", status: "writing", content: "" };

describe("saveSectionDraft", () => {
  it("saves as text and AI draft when the writer has written nothing", async () => {
    const { db, updates } = fake(base);
    const r = await saveSectionDraft(db, ID, "### Part\nText");
    expect(r.became_section_text).toBe(true);
    expect(updates).toEqual([{ ai_draft: "### Part\nText", content: "### Part\nText" }]);
  });
  it("never overwrites the writer's text", async () => {
    const { db, updates } = fake({ ...base, content: "My own words" });
    const r = await saveSectionDraft(db, ID, "Draft");
    expect(r.became_section_text).toBe(false);
    expect(updates).toEqual([{ ai_draft: "Draft" }]);
  });
  it("replaces the writer's text only after their yes, and still counts as started by AI", async () => {
    const { db, updates } = fake({ ...base, content: "My own words" });
    expect((await saveSectionDraft(db, ID, "Draft", true)).became_section_text).toBe(true);
    expect(updates).toEqual([{ ai_draft: "Draft", content: "Draft" }]);
    const busy = fake({ ...base, content: "My own words" }, undefined, { conflict: true });
    await expect(saveSectionDraft(busy.db, ID, "Draft", true)).rejects.toThrow(/nothing was saved/);
    expect(busy.updates).toHaveLength(1);
  });
  it("takes ## headings only when the format is one section, and never a # heading", async () => {
    const one = { writing: { ai_draft: true }, outline: { mode: "off" } };
    const { db, updates } = fake(base, one);
    await saveSectionDraft(db, ID, "Opening.\n\n## Part\n\nText");
    expect(updates[0].content).toBe("Opening.\n\n## Part\n\nText");
    await expect(saveSectionDraft(fake(base, one).db, ID, "# Title\nx")).rejects.toThrow(/title/);
    await expect(saveSectionDraft(fake(base, { ...one, outline: { mode: "free" } }).db, ID, "## Part\nx")).rejects.toThrow(/###/);
  });
  it("refuses written, unprepared, empty, # headings and recipes without AI drafts", async () => {
    await expect(saveSectionDraft(fake({ ...base, status: "written" }).db, ID, "x")).rejects.toThrow(WritError);
    await expect(saveSectionDraft(fake({ ...base, status: "research" }).db, ID, "x")).rejects.toThrow(/prepared/);
    await expect(saveSectionDraft(fake(base).db, ID, "  ")).rejects.toThrow(/empty/);
    await expect(saveSectionDraft(fake(base).db, ID, "## Own heading\nx")).rejects.toThrow(/###/);
    await expect(saveSectionDraft(fake(base, { writing: { ai_draft: false } }).db, ID, "x")).rejects.toThrow(/switched off/);
  });
});

/** A stand-in with several tables, a recorded rpc, and recorded updates, for the start/scope flow. */
function fakeFlow(opts: { piece?: Record<string, unknown>; companies?: unknown[]; formats?: unknown[]; rpcError?: string } = {}) {
  const updates: { table: string; patch: unknown }[] = [];
  const rpcs: { fn: string; args: Record<string, unknown> }[] = [];
  const rows: Record<string, unknown[]> = {
    companies: opts.companies ?? [{ id: "c1", name: "Acme" }],
    formats: opts.formats ?? [{ id: "f1", company_id: "c1", name: "Blog post", description: "" }],
  };
  const piece = { id: ID, code: "SI-0099", title: "T", stage: "contract", company_id: "c1", recipe: { contract: { mode: "full" } }, ...opts.piece };
  const db = {
    from(table: string) {
      const q: Record<string, unknown> = {};
      const chain = () => q;
      Object.assign(q, {
        select: chain, eq: chain, ilike: chain, order: chain,
        maybeSingle: async () => ({ data: table === "pieces" ? piece : null, error: null }),
        then: (res: (v: unknown) => void) => res({ data: table === "pieces" ? [piece] : rows[table] ?? [], error: null }),
        update: (patch: unknown) => { updates.push({ table, patch }); return { eq: () => ({ select: async () => ({ data: [{ piece_id: ID }], error: null }) }) }; },
      });
      return q;
    },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      rpcs.push({ fn, args });
      if (fn === "confirm_contract" && !opts.rpcError) piece.stage = "research";
      return opts.rpcError ? { data: null, error: { message: opts.rpcError } } : { data: ID, error: null };
    },
  } as unknown as SupabaseClient;
  return { db, updates, rpcs };
}

describe("startPiece", () => {
  it("creates the piece through create_piece with the single company and a named format", async () => {
    const { db, rpcs } = fakeFlow();
    const r = await startPiece(db, { title: " My piece ", topic: "Topic", format: "blog post" });
    expect(rpcs).toHaveLength(1);
    expect(rpcs[0].fn).toBe("create_piece");
    expect(rpcs[0].args).toMatchObject({ target_company: "c1", piece_title: "My piece", piece_topic: "Topic", format: "f1" });
    expect(r).toMatchObject({ code: "SI-0099", stage: "contract", scope_step_open: true, max_scope_points: 7 });
  });
  it("asks which company when there are several, and rejects an unknown format or empty fields", async () => {
    const two = fakeFlow({ companies: [{ id: "c1", name: "Acme" }, { id: "c2", name: "Beta" }] }).db;
    await expect(startPiece(two, { title: "T", topic: "x" })).rejects.toThrow(/which company/i);
    await expect(startPiece(fakeFlow().db, { title: "T", topic: "x", format: "nope" })).rejects.toThrow(/format/i);
    await expect(startPiece(fakeFlow().db, { title: "  ", topic: "x" })).rejects.toThrow(WritError);
    await expect(startPiece(fakeFlow().db, { title: "T", topic: " " })).rejects.toThrow(/topic/i);
  });
  it("reports a clear error when Writ refuses", async () => {
    await expect(startPiece(fakeFlow({ rpcError: "not a member of this company" }).db, { title: "T", topic: "x" })).rejects.toThrow(/not a member/);
  });
});

describe("saveScope and confirmScope", () => {
  it("saves the question and points with generated ids", async () => {
    const { db, updates } = fakeFlow();
    const r = await saveScope(db, "SI-0099", " Why? ", ["One", " Two ", ""]);
    expect(r.points).toEqual(["One", "Two"]);
    const patch = updates[0].patch as { core_question: string; expectations: { id: string; text: string }[] };
    expect(patch.core_question).toBe("Why?");
    expect(patch.expectations.map((e) => e.text)).toEqual(["One", "Two"]);
    expect(new Set(patch.expectations.map((e) => e.id)).size).toBe(2);
  });
  it("enforces the point limit for the format, and only while the scope is open", async () => {
    const lite = fakeFlow({ piece: { recipe: { contract: { mode: "lite" } } } }).db;
    await expect(saveScope(lite, "SI-0099", "Q?", ["a", "b", "c"])).rejects.toThrow(/1 to 2/);
    await expect(saveScope(fakeFlow().db, "SI-0099", "Q?", Array(8).fill("p"))).rejects.toThrow(/1 to 7/);
    await expect(saveScope(fakeFlow().db, "SI-0099", " ", ["a"])).rejects.toThrow(/question/);
    await expect(saveScope(fakeFlow().db, "SI-0099", "Q?", [])).rejects.toThrow(/points/);
    await expect(saveScope(fakeFlow({ piece: { stage: "research" } }).db, "SI-0099", "Q?", ["a"])).rejects.toThrow(/not open/);
  });
  it("confirms through confirm_contract and reports the new stage, or Writ's own refusal", async () => {
    const ok = fakeFlow();
    const r = await confirmScope(ok.db, "SI-0099");
    expect(ok.rpcs[0]).toEqual({ fn: "confirm_contract", args: { target_piece: ID } });
    expect(r).toMatchObject({ confirmed: true, stage: "research" });
    await expect(confirmScope(fakeFlow({ rpcError: "add the core question first" }).db, "SI-0099")).rejects.toThrow(/core question/);
  });
  it("refuses to confirm when the scope step is not open, without calling Writ", async () => {
    const past = fakeFlow({ piece: { stage: "outline" } });
    await expect(confirmScope(past.db, "SI-0099")).rejects.toThrow(/not open/);
    expect(past.rpcs).toHaveLength(0);
  });
});

describe("startPiece details", () => {
  it("sends empty strings, not nulls, for the optional text fields, and null for no format", async () => {
    const { db, rpcs } = fakeFlow();
    await startPiece(db, { title: "T", topic: "x" });
    expect(rpcs[0].args).toMatchObject({ keyword: "", piece_goal: "", audience: "", timing: "", format: null });
  });
  it("finds the company by name or id, and reports a scope step that the format skips", async () => {
    const two = [{ id: "c1", name: "Acme" }, { id: "c2", name: "Beta" }];
    const byName = fakeFlow({ companies: two, formats: [] });
    await startPiece(byName.db, { title: "T", topic: "x", company: "beta" });
    expect(byName.rpcs[0].args.target_company).toBe("c2");
    const byId = fakeFlow({ companies: two, formats: [] });
    await startPiece(byId.db, { title: "T", topic: "x", company: "c1" });
    expect(byId.rpcs[0].args.target_company).toBe("c1");
    const skipped = await startPiece(fakeFlow({ piece: { stage: "research" } }).db, { title: "T", topic: "x" });
    expect(skipped.scope_step_open).toBe(false);
  });
  it("refuses a blank format, an ambiguous format name, and a format from another company", async () => {
    await expect(startPiece(fakeFlow().db, { title: "T", topic: "x", format: "  " })).rejects.toThrow(/blank/);
    const dup = fakeFlow({ formats: [
      { id: "f1", company_id: "c1", name: "Blog", description: "" },
      { id: "f2", company_id: "c1", name: "blog", description: "" },
    ] });
    await expect(startPiece(dup.db, { title: "T", topic: "x", format: "Blog" })).rejects.toThrow(/More than one/);
    const other = fakeFlow({ formats: [{ id: "f9", company_id: "c2", name: "Elsewhere", description: "" }] });
    await expect(startPiece(other.db, { title: "T", topic: "x", format: "f9" })).rejects.toThrow(/does not exist/);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Research, outline and section preparation
// ---------------------------------------------------------------------------------------------------------------------

const SEC = "33333333-3333-4333-8333-333333333333";
const R1 = "44444444-4444-4444-8444-444444444444";
const R2 = "55555555-5555-4555-8555-555555555555";

interface WriteOpts {
  piece?: Record<string, unknown>;
  contract?: unknown;
  section?: Record<string, unknown>;
  sections?: unknown[];
  research?: unknown[];
  rpc?: (fn: string, args: Record<string, unknown>, state: { section: Record<string, unknown>; piece: Record<string, unknown> }) => { data?: unknown; error?: { message: string; code?: string } } | undefined;
  updateMiss?: boolean;
}

/** A stand-in with the tables the research, outline and preparation functions read, and a scriptable rpc. */
function fakeWrite(opts: WriteOpts = {}) {
  const updates: { table: string; patch: Record<string, unknown> }[] = [];
  const inserts: { table: string; row: Record<string, unknown> }[] = [];
  const rpcs: { fn: string; args: Record<string, unknown> }[] = [];
  const piece: Record<string, unknown> = { id: ID, code: "SI-0099", title: "T", stage: "writing", company_id: "c1", recipe: {}, ...opts.piece };
  const section: Record<string, unknown> = { id: SEC, piece_id: ID, heading: "Why it matters", status: "research", ...opts.section };
  const state = { piece, section };
  const research = opts.research ?? [{ id: R1, statement: "s1", source_type: "web", sources: { title: "T1", url: "https://a.example" } }, { id: R2, statement: "s2", source_type: "data", sources: { title: "T2", url: "https://b.example" } }];
  const contract = opts.contract ?? { expectations: [{ id: "e1", text: "First" }, { id: "e2", text: "Second" }] };
  const db = {
    from(table: string) {
      const q: Record<string, unknown> = {};
      const chain = () => q;
      Object.assign(q, {
        select: chain, eq: chain, ilike: chain, order: chain, in: chain,
        maybeSingle: async () => ({ data: table === "pieces" ? piece : table === "piece_contracts" ? contract : table === "piece_sections" ? section : null, error: null }),
        then: (res: (v: unknown) => void) => res({ data: table === "piece_sections" ? (opts.sections ?? [{ id: SEC, position: 1, heading: "H", purpose: "" }]) : table === "pieces" ? [piece] : research, error: null }),
        update: (patch: Record<string, unknown>) => {
          updates.push({ table, patch });
          const u: Record<string, unknown> = { eq: () => u, is: () => u, select: async () => ({ data: opts.updateMiss ? [] : [{ id: SEC }], error: null }) };
          return u;
        },
        insert: (row: Record<string, unknown>) => {
          inserts.push({ table, row });
          return { select: () => ({ maybeSingle: async () => ({ data: { id: "card1" }, error: null }) }) };
        },
      });
      return q;
    },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      rpcs.push({ fn, args });
      return opts.rpc?.(fn, args, state) ?? { data: null, error: null };
    },
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
  } as unknown as SupabaseClient;
  return { db, updates, inserts, rpcs, state };
}

const finding = { url: "https://a.example/x", statement: "A fact", source_type: "web" };

describe("addResearch", () => {
  it("passes the findings to add_research_findings and says that the writer decides", async () => {
    const { db, rpcs } = fakeWrite({ piece: { stage: "research" }, rpc: () => ({ data: { added: 1, new_sources: 1, item_ids: [R1] } }) });
    const r = await addResearch(db, "SI-0099", [finding], undefined, false);
    expect(rpcs[0]).toEqual({ fn: "add_research_findings", args: { target_piece: ID, findings: [finding], target_section: null, auto: false, gap_search: false } });
    expect(r).toMatchObject({ added: 1 });
    expect(String((r as { note: string }).note)).toMatch(/The writer decides/);
  });
  it("saves what the writer agreed to as approved, and tells the app where to find it", async () => {
    const { db, rpcs } = fakeWrite({ rpc: () => ({ data: { added: 1, new_sources: 1, item_ids: [R1] } }) });
    const r = await addResearch(db, "SI-0099", [finding], SEC, false, undefined, true);
    expect(rpcs[0].args).toEqual({ target_piece: ID, findings: [finding], target_section: SEC, auto: false, gap_search: false, approved: true });
    expect(String((r as { note: string }).note)).toMatch(/Saved as approved.*Read the section again/);
  });
  it("says how to add a source when the research is closed", async () => {
    const { db } = fakeWrite({ rpc: () => ({ error: { message: "this section's research is already finished" } }) });
    await expect(addResearch(db, "SI-0099", [finding], SEC)).rejects.toThrow(/show it to them, and on their yes call this again with approved_by_writer true/);
    const own = fakeWrite({ rpc: () => ({ error: { message: "research by search is switched off for this piece" } }) });
    await expect(addResearch(own.db, "SI-0099", [finding], SEC, false, undefined, true)).rejects.toThrow(/takes no sources.*writ_add_expert_answer/);
  });
  it("asks for the section when a piece is being written", async () => {
    const { db } = fakeWrite({ rpc: () => ({ error: { message: "piece-level research is finished" } }) });
    await expect(addResearch(db, "SI-0099", [finding], undefined, false, undefined, true)).rejects.toThrow(/with the section_id and approved_by_writer true/);
  });
  it("explains that the database change is missing when the function does not exist", async () => {
    const { db } = fakeWrite({ rpc: () => ({ error: { code: "PGRST202", message: "Could not find the function public.add_research_findings" } }) });
    await expect(addResearch(db, "SI-0099", [finding])).rejects.toThrow(/20261127000000_add_research_findings/);
    await expect(addResearch(db, "SI-0099", [finding], SEC, false, undefined, true)).rejects.toThrow(/20261228000000_late_source/);
  });
  it("passes on Writ's own refusal", async () => {
    const { db } = fakeWrite({ rpc: () => ({ error: { message: "confirm the reader contract before researching" } }) });
    await expect(addResearch(db, "SI-0099", [finding])).rejects.toThrow(/reader contract/);
  });
});

// docs/specs/mcp-knowledge.md, criteria 18 to 25.
describe("the company's own material as research", () => {
  const own = { source_id: R2, statement: "Setup time fell", quote: "fell by half in one quarter", source_type: "data" };

  it("sends a card as its id only, and a library source with its words (18, 19)", async () => {
    const { db, rpcs } = fakeWrite({ rpc: () => ({ data: { added: 3, item_ids: [] } }) });
    await addResearch(db, "SI-0099", [{ card_id: ` ${R1} `, statement: "Other words", quote: "Other", source_type: "web" }, own, finding]);
    expect(rpcs[0].args.findings).toEqual([{ card_id: R1 }, own, finding]);
  });

  it("names the finding that is wrong, and saves nothing (18)", async () => {
    const { db, rpcs } = fakeWrite();
    const bad = (f: Parameters<typeof addResearch>[2][number]) => addResearch(db, "SI-0099", [finding, f]);
    await expect(bad({ ...finding, card_id: R1 })).rejects.toThrow("Nothing was saved. Finding 2: give exactly one of url, card_id or source_id.");
    await expect(bad({ statement: "X", source_type: "web" })).rejects.toThrow(/exactly one of/);
    await expect(bad({ card_id: "card 1" })).rejects.toThrow(/card_id must be the id/);
    await expect(bad({ source_id: R2, source_type: "web" })).rejects.toThrow(/statement is missing/);
    await expect(bad({ source_id: R2, statement: "X" })).rejects.toThrow(/source_type is missing/);
    expect(rpcs).toHaveLength(0);
  });

  it("says which quotes are not in the saved text, and which cards were there (20, 23)", async () => {
    const saved = { added: 2, item_ids: [R1, R2], already_there: [{ card_id: R1, status: "rejected" }] };
    const items = [{ id: R1, statement: "Setup time fell", status: "unreviewed", quote_status: "verified" }, { id: R2, statement: "Costs fell", status: "unreviewed", quote_status: "unverified" }];
    const { db } = fakeWrite({ research: items, rpc: () => ({ data: saved }) });
    const r = await addResearch(db, "SI-0099", [{ card_id: R1 }, own, { ...own, statement: "Costs fell" }]) as unknown as Record<string, string>;
    expect(r.library_quotes).toMatch(/^1 of 2 quotes were not found/);
    expect(r.quotes_not_found).toEqual(["Costs fell"]);
    expect(r.cards_there_already).toMatch(/1 card\(s\).*1 of them were rejected before/);
    // No page was involved, so nothing is said about pages.
    expect(r.note).not.toMatch(/pages/);
  });

  it("does not say that something was saved when every card was there (23)", async () => {
    const { db } = fakeWrite({ rpc: () => ({ data: { added: 0, item_ids: [], already_there: [{ card_id: R1, status: "approved" }] } }) });
    expect((await addResearch(db, "SI-0099", [{ card_id: R1 }])).note).toBe("Nothing new was saved.");
  });

  it("explains a missing database change, and a switch that is off (21)", async () => {
    const refuse = (message: string, f: Parameters<typeof addResearch>[2]) => addResearch(fakeWrite({ rpc: () => ({ error: { message } }) }).db, "SI-0099", f);
    // What a database without the change answers to a card.
    await expect(refuse("each finding needs a valid http(s) url", [{ card_id: R1 }])).rejects.toThrow(/20261229000000_knowledge/);
    await expect(refuse("research by search is switched off for this piece", [{ card_id: R1 }])).rejects.toThrow(/20261229000000_knowledge/);
    await expect(refuse("research by search is switched off for this piece", [{ card_id: R1 }, finding])).rejects.toThrow(/by search is switched off/);
    await expect(refuse("insight and data cards are switched off for this piece", [{ card_id: R1 }])).rejects.toThrow(/does not use them/);
    await expect(refuse("card not found", [{ card_id: R1 }])).rejects.toThrow(/card not found/);
  });

  it("gives a card's detail, and marks what is internal, wherever research is read (19, 25)", async () => {
    const row = (id: string, cards: unknown) => ({ id, statement: "S", quote: "42 percent", source_type: "card", secondary: false, status: "approved", quote_status: "cited", card_id: id, sources: null, cards });
    const research = [
      row(R1, { citation: "internal", source_who: "Priya", source_where: "Call" }), row(R2, { citation: "public", source_who: "Priya", source_where: "Call" }), row(SEC, null),
      { id: ID, statement: "Web", quote: "Q", source_type: "web", secondary: false, status: "approved", quote_status: "unverified", sources: { title: "A", url: "https://a.example" }, cards: null },
    ];
    const recipe = { writing: { ai_draft: true }, sections: { research: true }, checks: { fact: true } };
    const section = { id: SEC, piece_id: ID, heading: "H", purpose: "", status: "writing", content: "Text", expectation_ids: [], points: null, brief: null, structure: null };
    const { db } = fakeWrite({ piece: { recipe }, section, research });
    const read = (await getSection(db, SEC)).approved_research;
    expect(read.map((r) => [r.internal, r.detail, r.source])).toEqual([
      [true, "42 percent", ""], [false, "42 percent", "Priya, Call"], [true, "42 percent", ""], [undefined, undefined, "A"],
    ]);
    expect(((await getCheckInput(db, "SI-0099", SEC)) as unknown as { research: typeof read }).research.map((r) => [r.internal, r.detail])).toEqual(read.map((r) => [r.internal, r.detail]));
    expect((await getResearch(db, "SI-0099")).items.map((r) => (r as { internal?: boolean }).internal)).toEqual([true, false, true, undefined]);
  });
});

describe("reviewResearch, completeResearch and useResearch", () => {
  it("records each decision through review_item and stops at the first refusal", async () => {
    const ok = fakeWrite();
    const r = await reviewResearch(ok.db, [{ item: R1, decision: "approved" }, { item: R2, decision: "rejected", statement: " Better " }]);
    expect(r).toEqual({ decided: 2 });
    expect(ok.rpcs[1]).toEqual({ fn: "review_item", args: { item: R2, decision: "rejected", new_statement: "Better" } });
    const stop = fakeWrite({ rpc: (_fn, a) => (a.item === R2 ? { error: { message: "item not found" } } : undefined) });
    await expect(reviewResearch(stop.db, [{ item: R1, decision: "approved" }, { item: R2, decision: "approved" }])).rejects.toThrow(/1 earlier decisions were saved/);
    await expect(reviewResearch(fakeWrite().db, [{ item: "nope", decision: "approved" }])).rejects.toThrow(/not a research item id/);
  });
  it("finishes research only while it is open, through complete_piece_research", async () => {
    const ok = fakeWrite({ piece: { stage: "research" }, rpc: (fn, _a, s) => { if (fn === "complete_piece_research") s.piece.stage = "outline"; return undefined; } });
    expect(await completeResearch(ok.db, "SI-0099")).toMatchObject({ completed: true, stage: "outline" });
    const late = fakeWrite({ piece: { stage: "outline" } });
    await expect(completeResearch(late.db, "SI-0099")).rejects.toThrow(/not open/);
    expect(late.rpcs).toHaveLength(0);
  });
  it("copies each approved item into the section with use_piece_item", async () => {
    const { db, rpcs } = fakeWrite();
    expect(await useResearch(db, SEC, [R1, R2])).toEqual({ added: 2 });
    expect(rpcs.map((r) => r.fn)).toEqual(["use_piece_item", "use_piece_item"]);
    await expect(useResearch(db, "bad", [R1])).rejects.toThrow(/section_id/);
  });
});

describe("saveOutline and confirmOutline", () => {
  it("maps the scope point numbers to the scope's ids and reports points no section serves", async () => {
    const { db, rpcs } = fakeWrite({ piece: { stage: "outline" } });
    const r = await saveOutline(db, "SI-0099", [{ heading: " One ", purpose: "p", covers: [1] }, { heading: "Two", id: SEC }]);
    expect(rpcs[0].fn).toBe("save_outline");
    expect(rpcs[0].args.sections).toEqual([
      { heading: "One", purpose: "p", expectation_ids: ["e1"] },
      { id: SEC, heading: "Two", purpose: "", expectation_ids: [] },
    ]);
    expect(r.scope_points_not_covered).toEqual([{ n: 2, text: "Second" }]);
    expect(r.confirmed).toBe(false);
  });
  it("refuses a bad point number, too many or no sections, and an outline that is not open", async () => {
    const open = fakeWrite({ piece: { stage: "outline" } }).db;
    await expect(saveOutline(open, "SI-0099", [{ heading: "A", covers: [3] }])).rejects.toThrow(/1 to 2/);
    await expect(saveOutline(open, "SI-0099", [])).rejects.toThrow(/1 to 12/);
    await expect(saveOutline(open, "SI-0099", Array.from({ length: 13 }, (_, i) => ({ heading: `S${i}` })))).rejects.toThrow(/1 to 12/);
    await expect(saveOutline(open, "SI-0099", [{ heading: " " }])).rejects.toThrow(/heading/);
    await expect(saveOutline(fakeWrite({ piece: { stage: "writing" } }).db, "SI-0099", [{ heading: "A" }])).rejects.toThrow(/not open/);
  });
  describe("a post planned in beats", () => {
    const post = (over: Record<string, unknown> = {}) => fakeWrite({
      piece: { stage: "outline", recipe: { outline: { mode: "beats", template: ["Hook", "Close"] }, writing: { ai_draft: true } }, ...over },
      section: { status: "writing", content: "", structure: [{ type: "beat", name: "Hook", note: "The audit" }] },
      sections: [{ id: SEC, position: 1, heading: "T", purpose: "", content: "", structure: [{ type: "beat", name: "Hook", note: "The audit" }] }],
    });
    it("saves beats, not sections", async () => {
      const { db, rpcs } = post();
      expect(await saveOutline(db, "SI-0099", undefined, [{ name: " Hook ", line: " The audit " }, { name: "Close" }])).toMatchObject({ saved: true, beats: [{ name: "Hook", line: "The audit" }, { name: "Close", line: "" }] });
      expect(rpcs).toEqual([{ fn: "save_outline", args: { target_piece: ID, sections: [{ heading: "T", structure: [{ type: "beat", name: "Hook", note: "The audit" }, { type: "beat", name: "Close", note: "" }] }] } }]);
      await expect(saveOutline(db, "SI-0099", [{ heading: "A" }])).rejects.toThrow("This format is planned in beats. Send beats, not sections.");
      await expect(saveOutline(fakeWrite({ piece: { stage: "outline" } }).db, "SI-0099", undefined, [{ name: "Hook" }])).rejects.toThrow("This format has no beats. Send sections.");
      expect(rpcs).toHaveLength(1);
    });
    it("gives the beats with the piece and with its section", async () => {
      expect(await getPiece(post().db, "SI-0099")).toMatchObject({ beats: [{ name: "Hook", line: "The audit" }], workflow: { outline: "beats", beat_names: ["Hook", "Close"] } });
      expect(await getSection(post().db, SEC)).toMatchObject({ one_section: true, beats: [{ name: "Hook", line: "The audit" }], section: { planned_structure: [] } });
    });
    it("refuses headings in the draft, but not hashtags", async () => {
      const { db } = post({ stage: "writing" });
      for (const text of ["# Title\nx", "Text\n\n## Part", "### Small\nx"]) await expect(saveSectionDraft(db, SEC, text)).rejects.toThrow("A post has no headings. Remove the # lines.");
      expect(await saveSectionDraft(db, SEC, "We cut the audit.\n\n#marketing #writing")).toMatchObject({ saved: true });
    });
  });
  it("confirms through confirm_outline only while the outline is open", async () => {
    const ok = fakeWrite({ piece: { stage: "outline" }, rpc: (fn, _a, s) => { if (fn === "confirm_outline") s.piece.stage = "writing"; return undefined; } });
    expect(await confirmOutline(ok.db, "SI-0099")).toMatchObject({ confirmed: true, stage: "writing" });
    const late = fakeWrite({ piece: { stage: "writing" } });
    await expect(confirmOutline(late.db, "SI-0099")).rejects.toThrow(/not open/);
    expect(late.rpcs).toHaveLength(0);
    await expect(confirmOutline(fakeWrite({ piece: { stage: "outline" }, rpc: () => ({ error: { message: "add at least one section" } }) }).db, "SI-0099")).rejects.toThrow(/at least one section/);
  });
});

describe("saveSectionPoints", () => {
  const pts = [{ point: "Make the case", direction: "Use the data", evidence: "Figure from T2", refs: [2] }, { point: "Own view" }];
  it("saves points with research ids, finishes the section's research, confirms the brief and reports it ready", async () => {
    const { db, updates, rpcs } = fakeWrite({
      rpc: (fn, _a, s) => { if (fn === "complete_section_research") s.section.status = "brief"; return undefined; },
    });
    const r = await saveSectionPoints(db, SEC, pts);
    const saved = (updates[0].patch.points as { points: { point: string; refs: string[] }[] }).points;
    expect(saved.map((p) => p.refs)).toEqual([[R2], []]);
    expect(rpcs.map((x) => x.fn)).toEqual(["complete_section_research", "confirm_brief"]);
    expect(rpcs[1].args.bullets).toEqual([{ text: "Make the case: Use the data", refs: [R2] }, { text: "Own view", refs: [] }]);
    expect(r).toMatchObject({ saved: true, points: 2, status: "writing", ready_to_draft: true });
  });
  it("refreshes the brief when points are re-saved on a section already in writing, without a research call", async () => {
    const { db, rpcs } = fakeWrite({ section: { status: "writing" } });
    expect(await saveSectionPoints(db, SEC, pts)).toMatchObject({ ready_to_draft: true });
    expect(rpcs.map((x) => x.fn)).toEqual(["confirm_brief"]);
  });
  it("sets the brief too when the format skips the brief step (research finishes straight into writing)", async () => {
    const { db, rpcs } = fakeWrite({ rpc: (fn, _a, st) => { if (fn === "complete_section_research") st.section.status = "writing"; return undefined; } });
    await saveSectionPoints(db, SEC, pts);
    expect(rpcs.map((x) => x.fn)).toEqual(["complete_section_research", "confirm_brief"]);
  });
  it("refuses unknown research numbers, written sections, an unconfirmed outline, and bad input", async () => {
    await expect(saveSectionPoints(fakeWrite().db, SEC, [{ point: "x", refs: [9] }])).rejects.toThrow(/\[9\]/);
    await expect(saveSectionPoints(fakeWrite({ section: { status: "written" } }).db, SEC, pts)).rejects.toThrow(/already marked as written/);
    await expect(saveSectionPoints(fakeWrite({ piece: { stage: "outline" } }).db, SEC, pts)).rejects.toThrow(/outline must be confirmed/);
    await expect(saveSectionPoints(fakeWrite().db, SEC, [])).rejects.toThrow(/1 to 12/);
    await expect(saveSectionPoints(fakeWrite().db, SEC, [{ point: "  " }])).rejects.toThrow(/needs text/);
    await expect(saveSectionPoints(fakeWrite().db, "bad", pts)).rejects.toThrow(/section_id/);
  });
  it("tells the writer when the points are saved but the section's research is not finished", async () => {
    const { db } = fakeWrite({ rpc: (fn) => (fn === "complete_section_research" ? { error: { message: "2 items still need a decision" } } : undefined) });
    await expect(saveSectionPoints(db, SEC, pts)).rejects.toThrow(/Points saved, but .* 2 items still need a decision/);
  });
});

describe("getResearch", () => {
  it("numbers the items and flattens the source", async () => {
    const { db } = fakeWrite();
    const r = await getResearch(db, "SI-0099");
    expect(r.items.map((i) => [i.n, i.id, i.url])).toEqual([[1, R1, "https://a.example"], [2, R2, "https://b.example"]]);
  });
});

describe("review-driven fixes", () => {
  it("keeps a kept section's planned structure when the outline is saved again", async () => {
    const structure = [{ type: "answer" }];
    const { db, rpcs } = fakeWrite({ piece: { stage: "outline" }, sections: [{ id: SEC, position: 1, heading: "H", purpose: "", structure }] });
    await saveOutline(db, "SI-0099", [{ heading: "Kept", id: SEC }, { heading: "New" }]);
    const sent = rpcs[0].args.sections as Record<string, unknown>[];
    expect(sent[0]).toMatchObject({ id: SEC, structure });
    expect(sent[1]).not.toHaveProperty("structure");
  });
  it("saves an outline even if the scope row is missing", async () => {
    const { db } = fakeWrite({ piece: { stage: "outline" }, contract: null });
    const r = await saveOutline(db, "SI-0099", [{ heading: "A" }]);
    expect(r.saved).toBe(true);
  });
  it("reports how many research items Writ approved by itself, and says so", async () => {
    const auto = fakeWrite({ research: [{ id: R1, status: "approved" }, { id: R2, status: "approved" }], rpc: () => ({ data: { added: 2, item_ids: [R1, R2] } }) });
    const r = await addResearch(auto.db, "SI-0099", [finding, finding]);
    expect(r).toMatchObject({ auto_approved: 2 });
    expect(String((r as { note: string }).note)).toMatch(/approved automatically/);
    const manual = fakeWrite({ research: [{ id: R1, status: "unreviewed" }], rpc: () => ({ data: { added: 1, item_ids: [R1] } }) });
    expect(await addResearch(manual.db, "SI-0099", [finding])).toMatchObject({ auto_approved: 0 });
  });
  it("rejects a section id that is not an id, and explains a missing scope when research is refused", async () => {
    await expect(addResearch(fakeWrite().db, "SI-0099", [finding], "nope")).rejects.toThrow(/section_id/);
    const refused = fakeWrite({ rpc: () => ({ error: { message: "confirm the reader contract before researching" } }) });
    await expect(addResearch(refused.db, "SI-0099", [finding])).rejects.toThrow(/skips the scope step/);
  });
  it("gives each approved section item the cite number writ_get_section would show", async () => {
    const { db } = fakeWrite({ research: [
      { id: R1, status: "rejected", statement: "a", sources: null },
      { id: R2, status: "approved", statement: "b", sources: null },
      { id: SEC, status: "approved", statement: "c", sources: null },
    ] });
    const r = await getResearch(db, "SI-0099", SEC);
    expect(r.items.map((i) => i.cite)).toEqual([null, 1, 2]);
    expect((await getResearch(db, "SI-0099")).items.every((i) => i.cite === null)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// First-user onboarding: setup status, company creation, house-file documents
// ---------------------------------------------------------------------------------------------------------------------

interface SetupOpts {
  companies?: unknown[];
  formats?: unknown[];
  docs?: unknown[];
  pieces?: unknown[];
  docRow?: unknown;
  proposals?: unknown[];
  stale?: boolean;
  insertError?: string;
  rpcError?: string;
}

/** A stand-in for the setup tables, recording updates and rpc calls, with a signed-in user. */
function fakeSetup(opts: SetupOpts = {}) {
  const updates: { table: string; patch: Record<string, unknown> }[] = [];
  const inserts: { table: string; rows: Record<string, unknown>[] }[] = [];
  const rpcs: { fn: string; args: Record<string, unknown> }[] = [];
  const rows: Record<string, unknown[]> = {
    companies: opts.companies ?? [{ id: "c1", name: "Acme" }],
    formats: opts.formats ?? [],
    context_documents: opts.docs ?? [],
    pieces: opts.pieces ?? [],
    document_proposals: opts.proposals ?? [],
  };
  const db = {
    from(table: string) {
      const q: Record<string, unknown> = {};
      const chain = () => q;
      Object.assign(q, {
        select: chain, eq: chain, is: chain, order: chain,
        maybeSingle: async () => ({ data: table === "context_documents" ? (opts.docRow ?? null) : null, error: null }),
        then: (res: (v: unknown) => void) => res({ data: rows[table] ?? [], error: null }),
        update: (patch: Record<string, unknown>) => {
          updates.push({ table, patch });
          const u: Record<string, unknown> = { eq: () => u, select: async () => ({ data: opts.stale ? [] : [{ id: "d1" }], error: null }) };
          return u;
        },
        insert: (newRows: Record<string, unknown>[]) => {
          inserts.push({ table, rows: newRows });
          return { select: async () => (opts.insertError ? { data: null, error: { message: opts.insertError } } : { data: newRows.map((_, i) => ({ id: "n" + i })), error: null }) };
        },
      });
      return q;
    },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      rpcs.push({ fn, args });
      return opts.rpcError ? { data: null, error: { message: opts.rpcError } } : { data: "new-company-id", error: null };
    },
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
  } as unknown as SupabaseClient;
  return { db, updates, inserts, rpcs };
}

describe("getSetup", () => {
  it("is empty for a brand-new writer", async () => {
    expect(await getSetup(fakeSetup({ companies: [] }).db)).toEqual([]);
  });
  it("reports which house-file documents are filled, readiness, piece count and format profiles", async () => {
    const { db } = fakeSetup({
      formats: [{ id: "f1", company_id: "c1", name: "Blog", description: "d" }],
      docs: [
        { company_id: "c1", kind: "icp", format_id: null, content: "Who we sell to\n- CFOs" },
        { company_id: "c1", kind: "core_voice", format_id: null, content: "   " },
        { company_id: "c1", kind: "positioning", format_id: null, content: "" },
        { company_id: "c1", kind: "format_profile", format_id: "f1", content: "Short openings" },
        { company_id: "c2", kind: "core_voice", format_id: null, content: "someone else's" },
      ],
      pieces: [{ company_id: "c1" }, { company_id: "c1" }, { company_id: "c2" }],
    });
    const [co] = await getSetup(db);
    expect(co.house_file.icp).toEqual({ exists: true, filled: true, words: 6 });
    expect(co.house_file.core_voice).toMatchObject({ exists: true, filled: false, words: 0 });
    expect(co.house_file.strategy_notes).toEqual({ exists: false, filled: false, words: 0 });
    expect(co.house_file_ready).toBe(false);
    expect(co.pieces).toBe(2);
    expect(co.formats).toHaveLength(1);
    expect(co.formats[0]).toMatchObject({ id: "f1", name: "Blog", description: "d", template_key: null, style_profile_filled: true });
    expect(co.formats[0].workflow).toMatchObject({ scope: "full", outline: "free", ai_drafts: true });
  });
  it("is ready once ICP, core voice and positioning are filled, whatever strategy notes hold", async () => {
    const docs = ["icp", "core_voice", "positioning"].map((kind) => ({ company_id: "c1", kind, format_id: null, content: "text" }));
    const [co] = await getSetup(fakeSetup({ docs }).db);
    expect(co.house_file_ready).toBe(true);
  });
});

describe("createCompany", () => {
  it("creates through create_company with the trimmed name", async () => {
    const { db, rpcs } = fakeSetup({ companies: [] });
    expect(await createCompany(db, "  Northwind Logistics ")).toMatchObject({ created: true, company: "Northwind Logistics", company_id: "new-company-id" });
    expect(rpcs).toEqual([{ fn: "create_company", args: { company_name: "Northwind Logistics" } }]);
  });
  it("refuses a duplicate name, a too-short or too-long name, and passes on Writ's refusal", async () => {
    const dup = fakeSetup();
    await expect(createCompany(dup.db, "acme")).rejects.toThrow(/already have a company/);
    expect(dup.rpcs).toHaveLength(0);
    await expect(createCompany(fakeSetup({ companies: [] }).db, "A")).rejects.toThrow(/2 to 120/);
    await expect(createCompany(fakeSetup({ companies: [] }).db, "x".repeat(121))).rejects.toThrow(/2 to 120/);
    await expect(createCompany(fakeSetup({ companies: [], rpcError: "not signed in" }).db, "Acme Two")).rejects.toThrow(/not signed in/);
  });
  it("shows Writ's own message when a member or a person with no client may not add a company", async () => {
    await expect(createCompany(fakeSetup({ companies: [], rpcError: "Only an owner or editor can add companies." }).db, "Acme Two"))
      .rejects.toThrow("Could not create the company: Only an owner or editor can add companies.");
    await expect(createCompany(fakeSetup({ companies: [], rpcError: "You need an invitation to use Writ. Ask your team's owner or Writ for a link." }).db, "Acme Two"))
      .rejects.toThrow(/You need an invitation to use Writ/);
  });
});

describe("saveContextDocument and getContextDocuments", () => {
  it("saves into an empty document, recording who updated it", async () => {
    const { db, updates } = fakeSetup({ docRow: { id: "d1", content: "", version: 1 } });
    const r = await saveContextDocument(db, { kind: "icp", content: " ## Who we sell to\n- CFOs " });
    expect(r).toMatchObject({ saved: true, company: "Acme", kind: "icp", replaced: false, words: 7 });
    expect(updates[0]).toEqual({ table: "context_documents", patch: { content: "## Who we sell to\n- CFOs", updated_by: "u1" } });
  });
  it("never replaces existing text unless told to, and says how much is there", async () => {
    const { db, updates } = fakeSetup({ docRow: { id: "d1", content: "one two three", version: 1 } });
    await expect(saveContextDocument(db, { kind: "core_voice", content: "new" })).rejects.toThrow(/already has 3 words/);
    expect(updates).toHaveLength(0);
    const r = await saveContextDocument(db, { kind: "core_voice", content: "new", replace: true });
    expect(r).toMatchObject({ saved: true, replaced: true });
    expect(updates).toHaveLength(1);
  });
  it("refuses a bad kind, empty or oversized text, and a missing row", async () => {
    const ok = fakeSetup({ docRow: { id: "d1", content: "", version: 1 } }).db;
    await expect(saveContextDocument(ok, { kind: "other", content: "x" })).rejects.toThrow(/kind must be/);
    await expect(saveContextDocument(ok, { kind: "icp", content: "  " })).rejects.toThrow(/empty/);
    await expect(saveContextDocument(ok, { kind: "icp", content: "x".repeat(60001) })).rejects.toThrow(/too long/);
    await expect(saveContextDocument(fakeSetup().db, { kind: "icp", content: "x" })).rejects.toThrow(/not found/);
  });
  it("asks which company when there are several, and works with a named one", async () => {
    const two = { companies: [{ id: "c1", name: "Acme" }, { id: "c2", name: "Beta" }], docRow: { id: "d1", content: "", version: 1 } };
    await expect(saveContextDocument(fakeSetup(two).db, { kind: "icp", content: "x" })).rejects.toThrow(/which company/i);
    const r = await saveContextDocument(fakeSetup(two).db, { kind: "icp", content: "x", company: "beta" });
    expect(r.company).toBe("Beta");
  });
  it("lists all five documents with their state", async () => {
    const { db } = fakeSetup({ docs: [{ company_id: "c1", kind: "icp", format_id: null, content: "text here" }] });
    const r = await getContextDocuments(db);
    expect(r.documents.map((d) => d.kind)).toEqual(["icp", "core_voice", "positioning", "strategy_notes", "visual_style"]);
  });
});

describe("saveContextDocument safeguards", () => {
  it("leaves a document alone while the writer has changes waiting for review in the web app", async () => {
    const { db, updates } = fakeSetup({ docRow: { id: "d1", content: "", version: 1 }, proposals: [{ id: "p1" }] });
    await expect(saveContextDocument(db, { kind: "icp", content: "x" })).rejects.toThrow(/waiting for the writer's review/);
    expect(updates).toHaveLength(0);
  });
  it("does not overwrite an edit made after the document was read", async () => {
    const { db } = fakeSetup({ docRow: { id: "d1", content: "", version: 3 }, stale: true });
    await expect(saveContextDocument(db, { kind: "icp", content: "x" })).rejects.toThrow(/changed while you were working/);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Standard formats, workflow summaries, draft revisions, extra brief fields
// ---------------------------------------------------------------------------------------------------------------------

describe("FORMAT_PRESETS (generated from the app)", () => {
  type R = { contract: { mode: string }; outline: { mode: string; template: string[] }; research: { web_search: boolean; max_searches: number; serp: boolean }; sections: { research: boolean }; checks: { prose: boolean; seo: boolean }; image_prompts: { enabled: boolean } };
  const recipe = (key: string) => FORMAT_PRESETS.find((p) => p.key === key)!.recipe as unknown as R;

  it("has the standard formats with unique keys", () => {
    expect(FORMAT_PRESETS.length).toBeGreaterThanOrEqual(14);
    expect(new Set(FORMAT_PRESETS.map((p) => p.key)).size).toBe(FORMAT_PRESETS.length);
    for (const p of FORMAT_PRESETS) expect(p.name.length, p.key).toBeGreaterThan(0);
  });
  it("plans posts in beats, with light research, and a blog in sections", () => {
    for (const key of ["tl_linkedin", "promo_social", "short_social", "instagram_caption"]) {
      expect(recipe(key).outline, key).toEqual({ mode: "beats", template: ["Hook", "Point", "Proof", "Close"] });
      expect(recipe(key).sections.research, key).toBe(false);
      expect(recipe(key).checks.seo, key).toBe(false);
    }
    expect(recipe("tl_linkedin").research).toMatchObject({ web_search: true, max_searches: 3, serp: false });
    expect(recipe("instagram_caption").image_prompts.enabled).toBe(true);
    expect(recipe("longform_blog")).toMatchObject({ outline: { mode: "free" }, research: { max_searches: 6, serp: true }, sections: { research: true }, checks: { seo: true } });
  });
  it("has the Reads well check on, except where short lines are normal", () => {
    const off = FORMAT_PRESETS.filter((p) => !recipe(p.key).checks.prose).map((p) => p.key).sort();
    expect(off).toEqual(["instagram_carousel", "linkedin_carousel", "short_video_script", "video_script", "webinar_outline", "x_thread"]);
  });
  it("keeps a fixed outline's sections for the formats that have them", () => {
    expect(FORMAT_PRESETS.filter((p) => recipe(p.key).outline.mode === "fixed").map((p) => p.key).sort())
      .toEqual(["case_study", "instagram_carousel", "linkedin_carousel", "short_video_script", "video_script", "webinar_outline", "x_thread"]);
    for (const p of FORMAT_PRESETS) if (recipe(p.key).outline.mode === "fixed") expect(recipe(p.key).outline.template.length, p.key).toBeGreaterThan(0);
  });
});

describe("workflowOf", () => {
  it("summarises scope size, outline kind, research and what the brief asks for", () => {
    expect(workflowOf(null)).toMatchObject({ scope: "full", research: { web_search: true, review: true, serp: false }, outline: "free", brief_asks_for: [], ai_drafts: true, checks: { grammar: false } });
    // The settings of the removed steps, which old formats still have, say nothing here.
    const old = workflowOf({ analysis: { enabled: true, gaps: true }, outline: { mode: "free", seo_geo_check: true } } as never);
    expect(Object.keys(old).filter((k) => /gap|seo_geo/.test(k))).toEqual([]);
    const w = workflowOf({
      brief: { goal: true, customer: true, offer: false }, contract: { mode: "lite" }, research: { web_search: false, review: false },
      outline: { mode: "fixed", template: ["Hook", "Point"] }, writing: { ai_draft: false },
    });
    expect(w).toMatchObject({ scope: "lite", research: { web_search: false, review: false }, outline: "fixed", fixed_sections: ["Hook", "Point"], brief_asks_for: ["goal", "customer"], ai_drafts: false });
  });
});

describe("addFormats", () => {
  it("adds every standard format to a company that has none, with its recipe", async () => {
    const { db, inserts } = fakeSetup({ formats: [] });
    const r = await addFormats(db, {});
    expect(r.added).toHaveLength(FORMAT_PRESETS.length);
    expect(inserts).toHaveLength(1);
    expect(inserts[0].table).toBe("formats");
    expect(inserts[0].rows[0]).toMatchObject({ company_id: "c1", template_key: FORMAT_PRESETS[0].key, name: FORMAT_PRESETS[0].name });
    expect(inserts[0].rows[0].recipe).toEqual(FORMAT_PRESETS[0].recipe);
  });
  it("leaves formats the company already has alone (same template or same name) and adds nothing if all exist", async () => {
    const have = [
      { id: "f1", company_id: "c1", name: "Custom name", description: "", template_key: FORMAT_PRESETS[0].key },
      { id: "f2", company_id: "c1", name: FORMAT_PRESETS[1].name.toUpperCase(), description: "", template_key: null },
    ];
    const some = fakeSetup({ formats: have });
    const r = await addFormats(some.db, {});
    expect(r.already_there).toEqual([FORMAT_PRESETS[0].name, FORMAT_PRESETS[1].name]);
    expect(r.added).toHaveLength(FORMAT_PRESETS.length - 2);
    const all = fakeSetup({ formats: FORMAT_PRESETS.map((p, i) => ({ id: "f" + i, company_id: "c1", name: p.name, description: "", template_key: p.key })) });
    const none = await addFormats(all.db, {});
    expect(none.added).toEqual([]);
    expect(all.inserts).toHaveLength(0);
  });
  it("adds only the named templates, rejects unknown ones, needs a company name when there are several, and passes on errors", async () => {
    const one = fakeSetup();
    const r = await addFormats(one.db, { templates: [FORMAT_PRESETS[2].key] });
    expect(r.added).toEqual([FORMAT_PRESETS[2].name]);
    await expect(addFormats(fakeSetup().db, { templates: ["nope"] })).rejects.toThrow(/Unknown formats: nope/);
    const two = { companies: [{ id: "c1", name: "Acme" }, { id: "c2", name: "Beta" }] };
    await expect(addFormats(fakeSetup(two).db, {})).rejects.toThrow(/which company/i);
    await expect(addFormats(fakeSetup({ insertError: "permission denied" }).db, {})).rejects.toThrow(/permission denied/);
  });
  it("tells a member that only an editor can add formats, instead of showing the database error", async () => {
    const member = fakeSetup({ insertError: 'new row violates row-level security policy for table "formats"' });
    await expect(addFormats(member.db, {})).rejects.toThrow("Only an editor can add formats. Ask an editor of this company to do it.");
  });
});

describe("draft revisions", () => {
  it("replaces the section text with a revision while the text is still the last AI draft", async () => {
    const { db, updates } = fake({ ...base, content: "First draft\n", ai_draft: "First draft" });
    const r = await saveSectionDraft(db, ID, "Second draft");
    expect(r.became_section_text).toBe(true);
    expect(updates).toEqual([{ ai_draft: "Second draft", content: "Second draft" }]);
  });
  it("keeps text the writer has edited, saving the revision beside it as the AI draft", async () => {
    const { db, updates } = fake({ ...base, content: "First draft, edited by me", ai_draft: "First draft" });
    const r = await saveSectionDraft(db, ID, "Second draft");
    expect(r.became_section_text).toBe(false);
    expect(updates).toEqual([{ ai_draft: "Second draft" }]);
  });
});

describe("startPiece extra brief fields", () => {
  it("sends only the extra fields that were given", async () => {
    const { db, rpcs } = fakeFlow();
    await startPiece(db, { title: "T", topic: "x", customer: " Globex ", approval_contact: "", offer: "  ", cta: "Book a demo" });
    expect(rpcs[0].args.extra).toEqual({ customer: "Globex", cta: "Book a demo" });
    const none = fakeFlow();
    await startPiece(none.db, { title: "T", topic: "x" });
    expect(none.rpcs[0].args.extra).toEqual({});
  });
  it("returns the format's workflow so the conversation can adapt", async () => {
    const r = await startPiece(fakeFlow({ piece: { recipe: { contract: { mode: "lite" }, outline: { mode: "fixed", template: ["A"] } } } }).db, { title: "T", topic: "x" });
    expect(r.workflow).toMatchObject({ scope: "lite", outline: "fixed", fixed_sections: ["A"] });
    expect(r.max_scope_points).toBe(2);
  });
});

describe("review fixes", () => {
  it("keeps the writer's text when it changes between the read and the write, and still saves the AI draft", async () => {
    const { db, updates } = fake({ ...base, content: "First draft", ai_draft: "First draft" }, undefined, { conflict: true });
    const r = await saveSectionDraft(db, ID, "Second draft");
    expect(r.became_section_text).toBe(false);
    expect(updates).toEqual([{ ai_draft: "Second draft", content: "Second draft" }, { ai_draft: "Second draft" }]);
  });
  it("treats empty text with an old AI draft as empty, and text reverted to the AI draft as untouched", async () => {
    const empty = fake({ ...base, content: "  ", ai_draft: "Old" });
    expect((await saveSectionDraft(empty.db, ID, "New")).became_section_text).toBe(true);
    const reverted = fake({ ...base, content: "Old", ai_draft: "Old" });
    expect((await saveSectionDraft(reverted.db, ID, "New")).became_section_text).toBe(true);
    const unrelated = fake({ ...base, content: "Something else", ai_draft: "" });
    expect((await saveSectionDraft(unrelated.db, ID, "New")).became_section_text).toBe(false);
  });
  it("ignores covers when the format has no scope points", async () => {
    const { db, rpcs } = fakeWrite({ piece: { stage: "outline" }, contract: { expectations: [] } });
    const r = await saveOutline(db, "SI-0099", [{ heading: "A", covers: [1] }]);
    expect(r.saved).toBe(true);
    expect((rpcs[0].args.sections as { expectation_ids: string[] }[])[0].expectation_ids).toEqual([]);
  });
  it("says when a fixed outline's sections were changed, and not when they were kept", async () => {
    const recipe = { outline: { mode: "fixed", template: ["Hook", "Point"] } };
    const kept = fakeWrite({ piece: { stage: "outline", recipe } });
    expect(await saveOutline(kept.db, "SI-0099", [{ heading: "Hook" }, { heading: "Point" }])).not.toHaveProperty("differs_from_fixed_outline");
    const changed = fakeWrite({ piece: { stage: "outline", recipe } });
    expect(await saveOutline(changed.db, "SI-0099", [{ heading: "Hook" }])).toMatchObject({ differs_from_fixed_outline: true, fixed_outline: ["Hook", "Point"] });
    const free = fakeWrite({ piece: { stage: "outline", recipe: { outline: { mode: "free", template: [] } } } });
    expect(await saveOutline(free.db, "SI-0099", [{ heading: "Anything" }])).not.toHaveProperty("differs_from_fixed_outline");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Alignment check, the writer's own knowledge, section and final checks
// ---------------------------------------------------------------------------------------------------------------------

const FULL = FORMAT_PRESETS.find((p) => p.key === "longform_blog")!.recipe;
const OFF = { ...FULL, checks: { grammar: false, fact: false, contract: false, seo: false, geo: false } };
const CONTRACT = { core_question: "Why?", expectations: [{ id: "e1", text: "First" }, { id: "e2", text: "Second" }] };
const ITEMS = [
  { id: R1, statement: "Fact one", source_type: "web", sources: { title: "T1", url: "https://a.example" } },
  { id: R2, statement: "Fact two", source_type: "data", sources: { title: "T2", url: "https://b.example" } },
];

describe("the alignment check of the outline", () => {
  const BASIS = { outline: "o1", scope: "s1" };
  const S2 = "66666666-6666-4666-8666-666666666666";
  const ROWS = [
    { id: SEC, position: 1, level: 2, heading: "Why X", purpose: " Shows the cost ", expectation_ids: ["e2", "gone"] },
    { id: R1, position: 2, level: 3, heading: "A closer look", purpose: "", expectation_ids: [] },
    { id: S2, position: 3, level: 2, heading: "What to do", purpose: "", expectation_ids: [] },
  ];
  const mk = (over: Partial<WriteOpts> = {}, basis: unknown = BASIS) => fakeWrite({
    contract: CONTRACT, sections: ROWS, rpc: (fn) => (fn === "outline_basis" ? { data: basis } : undefined), ...over,
    piece: { stage: "outline", recipe: FULL, title: "T", topic: "planning", primary_keyword: "", goal: "Book demos", audience_notes: "", outline_confirmed_at: null, ...over.piece },
  });
  const good = { basis: BASIS, verdict: "matches" as const, core_question: { status: "answered" as const, text: "\"Why X\" answers it." }, problems: [] };
  const saved = (u: { patch: Record<string, unknown> }[]) => u[0].patch.outline_alignment as Record<string, unknown>;

  it("gives only what the piece has, with the main sections and points numbered, and the rules", async () => {
    const r = await getReviewInput(mk().db, "SI-0099", "outline");
    expect(r).toMatchObject({
      scope: "outline", basis: BASIS, idea: { title: "T", topic: "planning", goal: "Book demos" }, core_question: "Why?",
      scope_points: [{ n: 1, text: "First" }, { n: 2, text: "Second" }], not_given: [],
      outline: [{ n: 1, heading: "Why X", direction: "Shows the cost", covers: [2], sub_headings: [{ heading: "A closer look" }] }, { n: 2, heading: "What to do" }],
    });
    expect((r as { idea: object }).idea).not.toHaveProperty("audience");
    expect((r as { how_to_check: string }).how_to_check).toMatch(/Do not rewrite it/);
    // No research, and nothing about search.
    expect(JSON.stringify(r)).not.toMatch(/Fact one|landscape/);
    const bare = await getAlignmentInput(mk({ contract: { core_question: "", expectations: [] }, piece: { goal: " " } }).db, "SI-0099");
    expect(bare).not.toHaveProperty("core_question");
    expect(bare.not_given).toEqual(["goal", "core_question", "points"]);
  });
  it("is refused for a confirmed outline, a format with no sections, an empty outline, and a database without the function", async () => {
    await expect(getAlignmentInput(mk({ piece: { outline_confirmed_at: "2026-12-24" } }).db, "SI-0099")).rejects.toThrow(/outline is confirmed/);
    await expect(getAlignmentInput(mk({ piece: { recipe: { outline: { mode: "beats" } } } }).db, "SI-0099")).rejects.toThrow(/no sections/);
    await expect(getAlignmentInput(mk({ sections: [] }).db, "SI-0099")).rejects.toThrow(/Save an outline first/);
    await expect(getAlignmentInput(mk({ rpc: () => ({ error: { code: "PGRST202", message: "Could not find the function" } }) }).db, "SI-0099")).rejects.toThrow(/20261225000000_outline_alignment/);
  });
  it("saves the result in the app's shape, with section ids for the numbers of the main sections", async () => {
    const { db, updates } = mk();
    const r = await saveAlignmentCheck(db, "SI-0099", { ...good, verdict: "mostly", problems: [
      { section: 2, title: " \"What to do\" pulls away ", text: "It is about trust." }, { section: 3, title: "No such section", text: "x" },
    ] });
    expect(r).toMatchObject({ saved: true, verdict: "mostly", problems: 1, dropped: 1 });
    expect(updates).toHaveLength(1);
    expect(Object.keys(updates[0].patch)).toEqual(["outline_alignment"]);
    expect(saved(updates)).toEqual({
      checked_at: expect.any(String), verdict: "mostly", core_question: good.core_question, skipped: [], basis: BASIS,
      problems: [{ section_id: S2, title: "\"What to do\" pulls away", text: "It is about trust." }],
    });
  });
  it("makes the verdict agree with the list", async () => {
    const verdict = async (a: Partial<Parameters<typeof saveAlignmentCheck>[2]>) => { const m = mk(); await saveAlignmentCheck(m.db, "SI-0099", { ...good, ...a }); return saved(m.updates).verdict; };
    const problems = [{ section: 1, title: "t", text: "x" }];
    expect(await verdict({ verdict: "pulls_away" })).toBe("matches");
    expect(await verdict({ problems })).toBe("mostly");
    expect(await verdict({ verdict: "pulls_away", problems })).toBe("pulls_away");
    expect(await verdict({ core_question: { status: "partly", text: "Half." } })).toBe("mostly");
  });
  it("is refused when the outline, scope or brief changed after it was read, and saves nothing", async () => {
    for (const now of [{ outline: "o2", scope: "s1" }, { outline: "o1", scope: "s2" }]) {
      const { db, updates } = mk({}, now);
      await expect(saveAlignmentCheck(db, "SI-0099", good)).rejects.toThrow("The outline, scope or brief changed after you read it. Read it again with writ_get_check_input, then check again.");
      expect(updates).toHaveLength(0);
    }
  });
  it("needs an answer on the core question when the piece has one, and ignores one when it has none", async () => {
    await expect(saveAlignmentCheck(mk().db, "SI-0099", { ...good, core_question: undefined })).rejects.toThrow(/core_question/);
    const none = mk({ contract: { core_question: null, expectations: CONTRACT.expectations } });
    await saveAlignmentCheck(none.db, "SI-0099", good);
    expect(saved(none.updates)).toMatchObject({ core_question: null, skipped: ["core_question"] });
    await expect(saveAlignmentCheck(mk({ updateMiss: true }).db, "SI-0099", good)).rejects.toThrow(/was confirmed/);
  });
});

describe("addExpertAnswer", () => {
  it("saves the writer's answer as a card and adds it to the research through Writ", async () => {
    const { db, inserts, rpcs } = fakeWrite();
    const r = await addExpertAnswer(db, "SI-0099", "  We saw a 30% drop after switching.  ");
    expect(inserts[0].table).toBe("cards");
    expect(inserts[0].row).toMatchObject({ company_id: "c1", type: "opinion", claim: "We saw a 30% drop after switching.", citation: "internal", origin: "manual", created_by: "u1" });
    expect(rpcs[0]).toEqual({ fn: "add_answer_to_research", args: { target_piece: ID, card: "card1", item_quote: "" } });
    expect(r.added).toBe(true);
    await expect(addExpertAnswer(fakeWrite().db, "SI-0099", "  ")).rejects.toThrow(/empty/);
  });
  it("is internal unless the writer says that the piece may quote it", async () => {
    const { db, inserts } = fakeWrite();
    expect(await addExpertAnswer(db, "SI-0099", "Acme saved 30 hours.", true)).toMatchObject({ internal: false, note: expect.stringMatching(/can be named and quoted/) });
    expect(inserts[0].row.citation).toBe("public");
    expect(await addExpertAnswer(db, "SI-0099", "Acme saved 30 hours.")).toMatchObject({ internal: true, note: expect.stringMatching(/never name or quote/) });
  });
  it("keeps a long answer whole in the card's detail", async () => {
    const long = "x".repeat(500);
    const { db, inserts } = fakeWrite();
    await addExpertAnswer(db, "SI-0099", long);
    expect((inserts[0].row.claim as string).length).toBe(400);
    expect(inserts[0].row.detail).toBe(long);
  });
});

describe("what older saved prompts may still send", () => {
  it("refuses a gap search with a clear message, and saves nothing", async () => {
    const { db, rpcs } = fakeWrite({ piece: { stage: "outline" } });
    await expect(addResearch(db, "SI-0099", [finding], undefined, false, "gap-0")).rejects.toThrow("Gap searches were removed. Add research at the Research step, or to a section.");
    expect(rpcs).toHaveLength(0);
    const plain = fakeWrite({ rpc: () => ({ data: { added: 1, item_ids: [R1] } }) });
    await addResearch(plain.db, "SI-0099", [finding]);
    expect(plain.rpcs[0].args.gap_search).toBe(false);
  });
  it("leaves an old benchmark result alone when an outline is saved", async () => {
    const { db, updates } = fakeWrite({ piece: { stage: "outline", analysis: { alignment: { verdict: "aligned", summary: "s" }, gaps: [] } } });
    await saveOutline(db, "SI-0099", [{ heading: "A" }]);
    expect(updates).toEqual([]);
  });
});

describe("section checks", () => {
  const SECTION = { id: SEC, piece_id: ID, heading: "Why", purpose: "p", status: "writing", content: "Teh text says 40% grew.", content_rev: 3, expectation_ids: ["e2"] };
  const mk = (extra: Partial<WriteOpts> = {}) => fakeWrite({ piece: { recipe: FULL }, section: SECTION, contract: CONTRACT, research: ITEMS, ...extra });

  it("gives Claude the saved text, its version, the numbered research and only the scope points the section owes", async () => {
    const r = (await getCheckInput(mk().db, "SI-0099", SEC)) as { section: { content_rev: number; text: string }; research: { n: number }[]; scope_points_owed: unknown[]; enabled: Record<string, boolean> };
    expect(r.section).toMatchObject({ content_rev: 3, text: SECTION.content });
    expect(r.research.map((x) => x.n)).toEqual([1, 2]);
    expect(r.scope_points_owed).toEqual([{ n: 1, text: "Second" }]);
    expect(r.enabled).toEqual({ grammar: true, fact: true, prose: true, contract: true });
    await expect(getCheckInput(mk({ section: { ...SECTION, content: "  " } }).db, "SI-0099", SEC)).rejects.toThrow(/no saved text/);
    expect((await getReviewInput(mk().db, "SI-0099", "section", SEC) as { scope: string }).scope).toBe("section");
    await expect(getReviewInput(mk().db, "SI-0099", "section")).rejects.toThrow(/section_id/);
  });
  it("saves grammar, fact and scope results in the app's shape, stamped with the text version", async () => {
    const { db, updates } = mk();
    const r = await saveSectionChecks(db, SEC, 3, {
      grammar: { suggestions: [{ original: "Teh text", replacement: "The text", reason: "spelling" }, { original: "not in the text", replacement: "x" }, { original: "same", replacement: "same" }] },
      fact: { flags: [{ sentence: "The text says 40% grew.", kind: "mismatch", issue: "Item says 30%", item: 2 }, { sentence: "Another claim.", kind: "unsupported", issue: "No source" }] },
      contract: { results: [{ expectation: 1, status: "partly", evidence: "says 40%", gap: "no cause given" }] },
    });
    expect(r).toMatchObject({ saved: true, grammar: { found: 1, dropped: 2 }, fact: { flags: 2 }, contract: { met: 0, partly: 1, missing: 0 } });
    const p = updates[0].patch as { grammar_check: Record<string, unknown>; fact_check: { flags: Record<string, unknown>[]; rev: number }; contract_check: { results: Record<string, unknown>[] } };
    expect(p.grammar_check).toMatchObject({ rev: 3, found: 1 });
    expect(p.fact_check.rev).toBe(3);
    expect(p.fact_check.flags).toEqual([
      { sentence: "The text says 40% grew.", kind: "mismatch", issue: "Item says 30%", item: 2, item_id: R2 },
      { sentence: "Another claim.", kind: "unsupported", issue: "No source", item: 0, item_id: null },
    ]);
    expect(p.contract_check.results).toEqual([{ expectation_id: "e2", text: "Second", status: "partly", evidence: "says 40%", gap: "no cause given" }]);
  });
  it("gives the notes the section was planned from, for the prose check", async () => {
    const points = { points: [{ point: "Growth is fast", direction: "say why it matters" }, { point: "No direction" }] };
    const read = async (extra: object, recipe: object = FULL) => (await getCheckInput(mk({ piece: { recipe }, section: { ...SECTION, ...extra } }).db, "SI-0099", SEC)) as { notes?: string[] };
    expect((await read({ points })).notes).toEqual(["Growth is fast: say why it matters", "No direction"]);
    expect((await read({ brief: [{ text: "answer: fast" }] })).notes).toEqual(["answer: fast"]);
    expect((await read({ points }, { ...FULL, checks: { ...FULL.checks, prose: false } })).notes).toBeUndefined();
  });
  it("saves the prose flags that can be applied, and drops the rest", async () => {
    const { db, updates } = mk();
    const r = await saveSectionChecks(db, SEC, 3, { prose: { flags: [
      { kind: "unexplained", original: "40% grew.", issue: " Why does it matter? " },
      { kind: "fragment", original: "Teh text", issue: "clipped", replacement: "The text" },
      { kind: "jump", original: "says 40% grew.", issue: "overlaps", replacement: "x" },
      { kind: "jump", original: "not in the text", issue: "x", replacement: "y" },
      { kind: "jump", original: "e", issue: "more than once", replacement: "y" },
    ] } });
    expect(r).toMatchObject({ saved: true, prose: { flags: 2, dropped: 3 } });
    expect(updates[0].patch.prose_check).toMatchObject({ rev: 3, flags: [
      { kind: "fragment", original: "Teh text", issue: "clipped", replacement: "The text" },
      { kind: "unexplained", original: "40% grew.", issue: "Why does it matter?", replacement: "" },
    ] });
  });
  it("counts the prose check as on for a workflow saved before it existed, and refuses it when switched off", async () => {
    const save = (recipe: object) => saveSectionChecks(mk({ piece: { recipe } }).db, SEC, 3, { prose: { flags: [] } });
    await expect(save({ checks: {} })).resolves.toMatchObject({ prose: { flags: 0 } });
    await expect(save({ checks: { prose: false } })).rejects.toThrow(/switched off/);
    await expect(saveSectionChecks(mk().db, SEC, 2, { prose: { flags: [] } })).rejects.toThrow(/text changed after it was read/);
  });
  it("marks a scope point the model skipped as missing and not assessed", async () => {
    const { db, updates } = mk({ section: { ...SECTION, expectation_ids: ["e1", "e2"] } });
    await saveSectionChecks(db, SEC, 3, { contract: { results: [{ expectation: 2, status: "met", evidence: "e" }] } });
    const res = (updates[0].patch.contract_check as { results: Record<string, unknown>[] }).results;
    expect(res[0]).toMatchObject({ expectation_id: "e1", status: "missing", gap: "Not assessed." });
    expect(res[1]).toMatchObject({ expectation_id: "e2", status: "met", gap: "" });
  });
  it("refuses stale text, checks the format does not use, a mismatch with no item, and a save that lost the race", async () => {
    await expect(saveSectionChecks(mk().db, SEC, 2, { grammar: { suggestions: [] } })).rejects.toThrow(/text changed after it was read/);
    await expect(saveSectionChecks(mk({ piece: { recipe: OFF } }).db, SEC, 3, { grammar: { suggestions: [] } })).rejects.toThrow(/switched off/);
    await expect(saveSectionChecks(mk({ piece: { recipe: OFF } }).db, SEC, 3, { fact: { flags: [] } })).rejects.toThrow(/switched off/);
    await expect(saveSectionChecks(mk().db, SEC, 3, { fact: { flags: [{ sentence: "s", kind: "mismatch", issue: "i" }] } })).rejects.toThrow(/must name the research item/);
    await expect(saveSectionChecks(mk().db, SEC, 3, {})).rejects.toThrow(/at least one/);
    await expect(saveSectionChecks(mk({ section: { ...SECTION, expectation_ids: [] } }).db, SEC, 3, { contract: { results: [] } })).rejects.toThrow(/owes no scope points/);
    await expect(saveSectionChecks(mk({ updateMiss: true }).db, SEC, 3, { grammar: { suggestions: [] } })).rejects.toThrow(/changed while the checks were being saved/);
  });
});

describe("final checks", () => {
  const SECS = [{ id: SEC, position: 1, heading: "One", purpose: "", content: "Body one" }, { id: R1, position: 2, heading: "Two", purpose: "", content: "Body two" }];
  it("gives the whole piece as text with the scope points and the search landscape", async () => {
    const { db } = fakeWrite({ piece: { recipe: FULL, title: "My piece" }, contract: CONTRACT, sections: SECS, research: [{ statement: "landscape" }] });
    const r = (await getCheckInput(db, "SI-0099")) as { piece_text: string; scope_points: unknown[]; search_landscape: string[]; enabled: Record<string, boolean> };
    expect(r.piece_text).toBe("# My piece\n\n## One\n\nBody one\n\n## Two\n\nBody two");
    expect(r.scope_points).toHaveLength(2);
    expect(r.search_landscape).toEqual(["landscape"]);
    expect(r.enabled).toEqual({ contract: true, seo: true, geo: true });
    await expect(getCheckInput(fakeWrite({ piece: { recipe: FULL }, contract: CONTRACT, sections: [{ id: SEC, position: 1, heading: "H", purpose: "", content: " " }] }).db, "SI-0099")).rejects.toThrow(/Nothing is written/);
  });
  it("saves the final scope check for every scope point and the SEO/GEO check with its meta fields", async () => {
    const { db, updates } = fakeWrite({ piece: { stage: "writing", recipe: FULL }, contract: CONTRACT });
    const r = await saveFinalChecks(db, "SI-0099", {
      contract: { results: [{ expectation: 1, status: "met", evidence: "e" }] },
      seo_geo: { checks: [{ area: "seo", check: "intent", status: "fine", evidence: "ok" }, { area: "geo", check: "freshness", status: "improve", evidence: "no dates", fix: "Add dates" }], meta_title: " Title ", meta_description: "Desc" },
    });
    expect(r).toMatchObject({ saved: true, contract: { met: 1, missing: 1 }, seo_geo: { checks: 2, to_improve: 1 } });
    const p = updates[0].patch as { final_check: { rev: null; results: Record<string, unknown>[] }; seo_geo_final: { checks: Record<string, unknown>[]; meta_title: string; meta_description: string } };
    expect(p.final_check.rev).toBeNull();
    expect(p.final_check.results.map((x) => x.status)).toEqual(["met", "missing"]);
    expect(p.seo_geo_final).toMatchObject({ meta_title: "Title", meta_description: "Desc" });
    expect(p.seo_geo_final.checks[1]).toMatchObject({ area: "geo", check: "freshness", label: "Freshness", fix: "Add dates" });
  });
  it("keeps to the areas the format uses, refuses unknown check keys, wrong stage, or nothing to save", async () => {
    const seoOnly = { ...FULL, checks: { ...(FULL as { checks: object }).checks, geo: false } };
    const { db, updates } = fakeWrite({ piece: { stage: "writing", recipe: seoOnly }, contract: CONTRACT });
    await saveFinalChecks(db, "SI-0099", { seo_geo: { checks: [{ area: "seo", check: "title", status: "fine" }, { area: "geo", check: "freshness", status: "fine" }] } });
    expect((updates[0].patch.seo_geo_final as { checks: unknown[] }).checks).toHaveLength(1);
    await expect(saveFinalChecks(fakeWrite({ piece: { stage: "writing", recipe: FULL } }).db, "SI-0099", { seo_geo: { checks: [{ area: "seo", check: "coverage_gap", status: "fine" }] } })).rejects.toThrow(/not a SEO check/);
    await expect(saveFinalChecks(fakeWrite({ piece: { stage: "outline", recipe: FULL } }).db, "SI-0099", { seo_geo: { checks: [] } })).rejects.toThrow(/once the piece is being written/);
    await expect(saveFinalChecks(fakeWrite({ piece: { stage: "writing", recipe: OFF } }).db, "SI-0099", { seo_geo: { checks: [] } })).rejects.toThrow(/switched off/);
    await expect(saveFinalChecks(fakeWrite({ piece: { stage: "writing", recipe: FULL } }).db, "SI-0099", {})).rejects.toThrow(/Give the contract/);
  });
});

describe("second review fixes", () => {
  it("keeps the whole of a long expert answer in the research item", async () => {
    const long = "y".repeat(450);
    const { db, rpcs } = fakeWrite();
    await addExpertAnswer(db, "SI-0099", long);
    expect(rpcs[0].args.item_quote).toBe(long);
  });
  it("never stores a blank gap for a scope point that is partly or not delivered", async () => {
    const SECTION = { id: SEC, piece_id: ID, heading: "H", status: "writing", content: "Some text", content_rev: 1, expectation_ids: ["e1", "e2"] };
    const { db, updates } = fakeWrite({ piece: { recipe: FULL }, section: SECTION, contract: CONTRACT });
    await saveSectionChecks(db, SEC, 1, { contract: { results: [{ expectation: 1, status: "partly" }, { expectation: 2, status: "missing", gap: "  " }] } });
    const res = (updates[0].patch.contract_check as { results: { gap: string }[] }).results;
    expect(res.map((r) => r.gap)).toEqual(["Only partly delivered.", "Not delivered."]);
  });
  it("numbers the research for the fact check from the piece when sections have no research of their own", async () => {
    const piece = { recipe: { ...FULL, outline: { ...(FULL as { outline: object }).outline, mode: "off" } } };
    const SECTION = { id: SEC, piece_id: ID, heading: "H", purpose: "", status: "writing", content: "Some text", content_rev: 1, expectation_ids: [] };
    const r = (await getCheckInput(fakeWrite({ piece, section: SECTION, contract: CONTRACT, research: ITEMS }).db, "SI-0099", SEC)) as { research: { n: number }[] };
    expect(r.research.map((x) => x.n)).toEqual([1, 2]);
  });
});

describe("the research of a section", () => {
  /** Records which items are asked for: the scope of the last read of research_items. */
  const asked = (recipe: Record<string, unknown>) => {
    const scopes: string[] = [];
    const { db, updates } = fakeWrite({ piece: { recipe }, section: { id: SEC, piece_id: ID, heading: "H", purpose: "", status: "writing", content: "", expectation_ids: [], points: null, brief: null, structure: null }, research: ITEMS });
    const from = db.from.bind(db);
    db.from = ((table: string) => {
      const q = from(table) as unknown as { eq: (k: string, v: unknown) => unknown };
      if (table === "research_items") { const eq = q.eq; q.eq = (k, v) => { if (k === "scope") scopes.push(String(v)); return eq(k, v); }; }
      return q;
    }) as never;
    return { db, scopes, updates };
  };
  it("is all of the piece's when the piece is one section, in the draft and in the points", async () => {
    for (const recipe of [{ outline: { mode: "beats", template: ["Hook"] } }, { outline: { mode: "off" } }]) {
      const w = asked(recipe);
      expect((await getSection(w.db, SEC)).approved_research.map((r) => r.n)).toEqual([1, 2]);
      await saveSectionPoints(w.db, SEC, [{ point: "P", refs: [2] }]);
      expect(w.scopes).toEqual(["piece", "piece"]);
    }
  });
  it("is the section's own in a piece with several sections, as the web app drafts from it", async () => {
    for (const research of [true, false]) {
      const w = asked({ outline: { mode: "fixed", template: ["A"] }, sections: { research } });
      await getSection(w.db, SEC);
      await saveSectionPoints(w.db, SEC, [{ point: "P", refs: [2] }]);
      expect(w.scopes).toEqual(["section", "section"]);
    }
  });
});

describe("image prompts", () => {
  const PIECE = { id: "p1", code: "WR-0004", title: "T", topic: "t", primary_keyword: "", goal: "", audience_notes: "", stage: "writing", company_id: "c1", format_id: null, outline_confirmed_at: null, recipe: { image_prompts: { enabled: true } }, updated_at: "" };
  const three = [
    { kind: "literal", shows: "shows the idea directly", prompt: "A desk, 4:5. Leave empty space where text will be added later." },
    { kind: "metaphor", shows: "one key on a ring", prompt: "A key, 4:5. Leave empty space where text will be added later." },
    { kind: "graphic", shows: "one line among many", prompt: "Lines, 4:5. Leave empty space where text will be added later." },
  ];
  /** A stand-in client: the piece row, its sections, the saved prompts, and a recorder for the save function. */
  function stub(o: { piece?: Record<string, unknown>; caption?: string[]; saved?: unknown; style?: string; rpcError?: string } = {}) {
    const calls: { fn: string; args: Record<string, unknown> }[] = [];
    const piece = o.piece ?? PIECE;
    const db = {
      from(table: string) {
        const q: Record<string, unknown> = {};
        const chain = () => q;
        Object.assign(q, {
          select: chain, eq: chain, is: chain, ilike: chain, order: chain,
          maybeSingle: async () => ({
            data: table === "pieces" ? { ...piece, image_prompts: o.saved ?? null } : table === "context_documents" ? (o.style ? { content: o.style } : null) : null,
            error: null,
          }),
          then: (res: (v: unknown) => void) => res({ data: table === "piece_sections" ? (o.caption ?? ["A caption."]).map((content) => ({ content })) : table === "pieces" ? [piece] : [], error: null }),
        });
        return q;
      },
      rpc: async (fn: string, args: Record<string, unknown>) => {
        calls.push({ fn, args });
        return o.rpcError ? { data: null, error: { message: o.rpcError } } : { data: { format: args.p_format ?? "4:5", variants: args.p_variants }, error: null };
      },
    } as unknown as SupabaseClient;
    return { db, calls };
  }

  it("reads the caption, the style and what is saved", async () => {
    const { db } = stub({ style: "Matte and blue." });
    const r = await getImagePromptInput(db, "WR-0004");
    expect(r.image_prompts_enabled).toBe(true);
    expect(r.caption).toBe("A caption.");
    expect(r.visual_style).toBe("Matte and blue.");
    expect(r.problem).toBeNull();
  });
  it("says why it cannot go on: step off, empty caption, signed off", async () => {
    expect((await getImagePromptInput(stub({ piece: { ...PIECE, recipe: {} } }).db, "WR-0004")).problem).toMatch(/switched off/);
    expect((await getImagePromptInput(stub({ caption: [] }).db, "WR-0004")).problem).toMatch(/caption/);
    expect((await getImagePromptInput(stub({ piece: { ...PIECE, stage: "done" } }).db, "WR-0004")).problem).toMatch(/signed off/);
  });
  it("saves three kinds through the save function, marked as AI-written", async () => {
    const { db, calls } = stub();
    await saveImagePrompts(db, "WR-0004", { format: "1:1", variants: three });
    expect(calls).toHaveLength(1);
    expect(calls[0].fn).toBe("save_image_prompts");
    expect(calls[0].args).toMatchObject({ p_piece: "p1", p_format: "1:1", p_by_ai: true });
    expect((calls[0].args.p_variants as unknown[]).length).toBe(3);
  });
  it("refuses a first save of fewer than three", async () => {
    const { db, calls } = stub();
    await expect(saveImagePrompts(db, "WR-0004", { variants: [three[0]] })).rejects.toThrow(/all three/);
    expect(calls).toHaveLength(0);
  });
  it("redoes one kind and keeps the others", async () => {
    const { db, calls } = stub({ saved: { format: "4:5", variants: three.map((v) => ({ ...v, edited: false })) } });
    await saveImagePrompts(db, "WR-0004", { variants: [{ kind: "metaphor", shows: "a new key", prompt: "New key, 4:5. Leave empty space where text will be added later." }] });
    const sent = calls[0].args.p_variants as { kind: string; prompt: string }[];
    expect(sent.map((v) => v.kind)).toEqual(["literal", "metaphor", "graphic"]);
    expect(sent[1].prompt).toMatch(/^New key/);
    expect(sent[0].prompt).toBe(three[0].prompt);
  });
  it("refuses repeated kinds, a long prompt, a bad format, a step that is off and a signed-off piece", async () => {
    const { db, calls } = stub();
    await expect(saveImagePrompts(db, "WR-0004", { variants: [three[0], three[0]] })).rejects.toThrow(/only once/);
    await expect(saveImagePrompts(db, "WR-0004", { variants: [{ ...three[0], prompt: "x".repeat(4001) }, three[1], three[2]] })).rejects.toThrow(/too long/);
    await expect(saveImagePrompts(db, "WR-0004", { format: "16:9", variants: three })).rejects.toThrow(/format/);
    await expect(saveImagePrompts(stub({ piece: { ...PIECE, recipe: {} } }).db, "WR-0004", { variants: three })).rejects.toThrow(/switched off/);
    await expect(saveImagePrompts(stub({ piece: { ...PIECE, stage: "done" } }).db, "WR-0004", { variants: three })).rejects.toThrow(/signed off/);
    expect(calls).toHaveLength(0);
  });
  it("tells the writer to apply the migration when the database lacks the new function", async () => {
    const { db } = stub({ rpcError: "Could not find the function public.save_image_prompts(p_by_ai, p_format, p_piece, p_variants) in the schema cache" });
    await expect(saveImagePrompts(db, "WR-0004", { variants: three })).rejects.toThrow(/20261207000000/);
  });
  it("lists the image prompts step in the workflow", () => {
    expect(workflowOf({ image_prompts: { enabled: true } } as never).image_prompts).toBe(true);
    expect(workflowOf({} as never).image_prompts).toBe(false);
  });
});
