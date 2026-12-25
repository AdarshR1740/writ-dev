import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { checkQuotes, confirmStillAccurate, createFromPlan, exportPiece, findPiece, getFinishedPiece, getPiece, listPieces, markSections, revisePiece, saveRepurposePlan } from "./writ.js";
import { madeFromEarlier } from "./writ/finished.js";

// The numbers in brackets are the acceptance criteria of docs/specs/mcp-finished-pieces.md.
type Row = Record<string, unknown>;
const id = (n: number) => `33333333-3333-4333-8333-${String(n).padStart(12, "0")}`;
const piece = (n: number, more: Row = {}) => ({ id: id(n), code: "SI-0012", version: 1, title: `Piece ${n}`, topic: "", primary_keyword: "", goal: "", audience_notes: "", stage: "done", company_id: "c1", format_id: null, outline_confirmed_at: "x", recipe: {}, updated_at: "2026-01-01", review_due_at: null, last_reviewed_at: null, companies: { name: "Acme" }, ...more });

/** A small database in memory that filters as the real one does. */
function fake(tables: Record<string, Row[]>, answer: (name: string, args: Row) => { data?: unknown; error?: { code?: string; message: string } } | undefined = () => undefined) {
  const rpcs: { name: string; args: Row }[] = [];
  const invoked: Row[] = [];
  const db = {
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc: async (name: string, args: Row) => { rpcs.push({ name, args }); return { data: null, error: null, ...answer(name, args) }; },
    functions: { invoke: async (_: string, o: { body: { items: string[] } }) => { invoked.push(o.body); return { data: { saved: false, results: o.body.items.map((item) => ({ item, result: "found" })) }, error: null }; } },
    from(table: string) {
      let rows = [...(tables[table] ?? [])];
      let patch: Row | null = null;
      const q: Record<string, unknown> = {};
      const keep = (f: (r: Row) => boolean) => { rows = rows.filter(f); return q; };
      Object.assign(q, {
        update: (v: Row) => { patch = v; return q; },
        insert: (v: Row) => { const r = { id: id(900), status: "draft", created_pieces: [], ...v }; (tables[table] ??= []).push(r); rows = [r]; return q; },
        select: () => { if (patch) for (const r of rows) Object.assign(r, patch); return q; }, limit: (n: number) => { rows = rows.slice(0, n); return q; },
        range: (a: number, b: number) => { rows = rows.slice(a, b + 1); return q; },
        order: (k: string, o?: { ascending?: boolean }) => { if (k === "id") return q; rows.sort((a, b) => String(a[k] ?? "").localeCompare(String(b[k] ?? "")) * (o?.ascending === false ? -1 : 1)); return q; },
        eq: (k: string, v: unknown) => keep((r) => r[k] === v),
        in: (k: string, v: unknown[]) => keep((r) => v.includes(r[k])),
        lte: (k: string, v: string) => keep((r) => r[k] !== null && String(r[k]) <= v),
        ilike: (k: string, v: string) => keep((r) => String(r[k]).toLowerCase() === v.replace(/\\/g, "").toLowerCase()),
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        // As the real one: at most 1000 rows, without a word about the rest.
        then: (res: (v: unknown) => void) => res({ data: rows.slice(0, 1000), error: null }),
      });
      return q;
    },
  } as unknown as SupabaseClient;
  return Object.assign(db, { rpcs, invoked, tables });
}

describe("naming a piece", () => {
  const two = fake({ pieces: [piece(2, { version: 2, stage: "writing" }), piece(1)] });

  it("takes a code, a code with a version in any case, or an id (1, 2)", async () => {
    expect((await findPiece(two, "si-0012")).id).toBe(id(2));
    expect((await findPiece(two, "SI-0012 v1")).id).toBe(id(1));
    expect((await findPiece(two, " si-0012  V2 ")).id).toBe(id(2));
    expect((await findPiece(two, id(1))).version).toBe(1);
  });

  it("names the versions there are (4)", async () => {
    await expect(findPiece(two, "SI-0012 v4")).rejects.toThrow("SI-0012 has no v4. Versions: v1, v2.");
    await expect(findPiece(two, "SI-*")).rejects.toThrow(/not found/);
    await expect(findPiece(two, "SI-0099")).rejects.toThrow("Piece SI-0099: not found (or you don't have access).");
  });

  it("refuses a code that two companies have, and gives the ids of the pieces (3)", async () => {
    const db = fake({ pieces: [piece(1), piece(2, { company_id: "c2" }), piece(3, { company_id: "c2", version: 2 })], companies: [{ id: "c1", name: "Acme" }, { id: "c2", name: "Beta" }] });
    await expect(findPiece(db, "SI-0012")).rejects.toThrow(`SI-0012 exists in more than one company: Acme (id ${id(1)}), Beta (id ${id(3)}). Use the piece id.`);
    // A version that only one of them has is no reason to guess.
    await expect(findPiece(db, "SI-0012 v2")).rejects.toThrow(/more than one company/);
  });

  it("says which version is signed off while a new one is in progress (2, 7)", async () => {
    const r = await getPiece(two, "SI-0012");
    expect(r).toMatchObject({ version: 2, version_note: "v2 is in progress. v1 is the signed-off version.", versions: [{ id: id(1), version: 1, stage: "done" }, { id: id(2), version: 2, stage: "writing" }] });
    expect(await getPiece(two, "SI-0012 v1")).not.toHaveProperty("version_note");
  });

  it("does not export an unfinished version, and names the one that is signed off (2)", async () => {
    await expect(exportPiece(two, "SI-0012", "details")).rejects.toThrow("SI-0012 v2 is not signed off yet (it is at writing). The signed-off version is SI-0012 v1: name it to use that one.");
  });

  it("gives what a piece was made from, with a newer version of the source (7)", async () => {
    const db = fake({
      pieces: [piece(1), piece(2, { version: 2 }), piece(3, { code: "LI-0004" }), piece(4, { code: "LI-0005", company_id: "c1" })],
      piece_links: [{ from_piece: id(1), to_piece: id(2), kind: "revision" }, { from_piece: id(1), to_piece: id(3), kind: "split" }, { from_piece: id(3), to_piece: id(4), kind: "adapt" }],
    });
    const r = await getPiece(db, "LI-0004");
    expect(r.made_from).toEqual([{ code: "SI-0012", version: 1, title: "Piece 1", kind: "split", id: id(1), newer_version: 2 }]);
    expect(r.made_into).toEqual([{ code: "LI-0005", version: 1, title: "Piece 4", kind: "adapt", id: id(4) }]);
  });

  it("keeps showing them on a new version (7)", async () => {
    const db = fake({
      pieces: [piece(1), piece(2, { version: 2 }), piece(3, { code: "LI-0004" }), piece(4, { code: "LI-0004", version: 2, stage: "writing" })],
      piece_links: [{ from_piece: id(1), to_piece: id(2), kind: "revision" }, { from_piece: id(1), to_piece: id(3), kind: "split" }, { from_piece: id(3), to_piece: id(4), kind: "revision" }],
    });
    expect((await getPiece(db, "LI-0004")).made_from).toMatchObject([{ code: "SI-0012", version: 1, newer_version: 2 }]);
    expect((await getPiece(db, "SI-0012 v2")).made_into).toMatchObject([{ code: "LI-0004", version: 1 }]);
  });
});

describe("listing pieces", () => {
  it("adds the version, the company and whether a newer signed-off version exists (5)", async () => {
    const db = fake({ pieces: [piece(1), piece(2, { version: 2 }), piece(3, { code: "X-1", version: 1 }), piece(4, { code: "X-1", version: 2, stage: "writing" })] });
    const r = await listPieces(db, {});
    expect(r.map((p) => [p.id, p.version, p.company, p.replaced])).toEqual([[id(1), 1, "Acme", true], [id(2), 2, "Acme", false], [id(3), 1, "Acme", false], [id(4), 2, "Acme", false]]);
  });

  it("lists what is due, the oldest first, also while a new version is unfinished (6)", async () => {
    const db = fake({ pieces: [
      piece(1, { review_due_at: "2026-03-01" }), piece(2, { version: 2, review_due_at: "2099-01-01" }),
      piece(3, { code: "B-1", review_due_at: "2026-02-01" }), piece(4, { code: "B-1", version: 2, stage: "writing" }),
      piece(5, { code: "C-1", review_due_at: "2026-01-01" }),
    ] });
    expect((await listPieces(db, { reviewDue: true })).map((p) => p.id)).toEqual([id(5), id(3)]);
    expect(await listPieces(fake({ pieces: [] }), { reviewDue: true })).toEqual([]);
    // More replaced versions than one answer of the database can hold do not hide a piece that is due.
    const many = Array.from({ length: 1100 }, (_, i) => piece(10 + i, { code: `R-${i}`, review_due_at: "2025-01-01" }));
    const newer = many.map((p, i) => ({ ...p, id: id(5000 + i), version: 2, review_due_at: "2099-01-01" }));
    expect((await listPieces(fake({ pieces: [...many, ...newer, piece(1, { review_due_at: "2026-01-01" })] }), { reviewDue: true })).map((p) => p.id)).toEqual([id(1)]);
    await expect(listPieces(db, { reviewDue: true, stage: "writing" })).rejects.toThrow(/Only signed-off pieces/);
  });
});

// --- Work on a finished piece ------------------------------------------------------------------------------------------

const S = (n: number, more: Row = {}) => ({ id: id(100 + n), piece_id: id(1), position: n, heading: `Section ${n}`, content: `Text ${n}`, level: 2, points: null, ...more });
const fact = (n: number, more: Row = {}) => ({ id: id(200 + n), piece_id: id(1), scope: "piece", section_key: null, source_id: `s${n}`, card_id: null, statement: `Fact ${n}`, quote: `the words ${n}`, source_type: "web", secondary: false,
  quote_status: "verified", quote_check: "found", quote_checked_at: "2026-01-01", status: "approved", sources: { title: `Source ${n}`, url: `https://example.com/${n}`, published: "2025-01-01" }, cards: null, ...more });
/** Fact 1 is used in section 1, which has a copy of it. */
const world = (more: Record<string, Row[]> = {}) => ({
  pieces: [piece(1)],
  piece_contracts: [{ piece_id: id(1), core_question: "Why?", expectations: [] }],
  piece_sections: [S(1, { points: { points: [{ point: "P", refs: [id(211)] }] } }), S(2)],
  research_items: [fact(1), fact(1, { id: id(211), scope: "section", section_key: id(101) }), fact(2), fact(3, { status: "rejected" })],
  ...more,
});

describe("reading a finished piece", () => {
  it("gives the text and each approved fact once, with where it is used (8)", async () => {
    const r = await getFinishedPiece(fake(world()), "SI-0012");
    expect(r.sections.map((s) => s.text)).toEqual(["Text 1", "Text 2"]);
    expect(r.research).toMatchObject([{ id: id(201), used_in: ["Section 1"], url: "https://example.com/1", published: "2025-01-01" }, { id: id(202), used_in: [] }]);
    expect(r).not.toHaveProperty("final_text");
  });

  it("gives a separate final text, and marks an internal card (10, 11)", async () => {
    const r = await getFinishedPiece(fake(world({ pieces: [piece(1, { final_text: "Final" })], research_items: [fact(4, { source_type: "card", card_id: "k", cards: { citation: "internal" }, sources: null })] })), "SI-0012");
    expect(r).toMatchObject({ final_text: "Final", final_text_note: "This is the text that was signed off. The section text may be older.", research: [{ internal: true }] });
  });

  it("refuses a piece that is not signed off (9)", async () => {
    await expect(getFinishedPiece(fake({ pieces: [piece(1, { stage: "writing" })] }), "SI-0012")).rejects.toThrow("This piece is not signed off yet (it is at writing). Use writ_get_piece.");
    await expect(getFinishedPiece(fake({ pieces: [piece(1), piece(2, { version: 2, stage: "writing" })] }), "SI-0012")).rejects.toThrow(/The signed-off version is SI-0012 v1/);
  });

  it("checks its quotes without saving, and corrects none (12)", async () => {
    const db = fake(world());
    const r = await checkQuotes(db, "SI-0012", {});
    expect(r.quotes_note).toMatch(/^This piece is signed off, so the results were not saved\./);
    // What was found before is looked at again; the copy and the rejected item are not.
    expect(db.invoked.flatMap((b) => b.items)).toEqual([id(201), id(202)]);
    await expect(checkQuotes(db, "SI-0012", { corrections: [{ item: id(201), quote: "x" }] })).rejects.toThrow("This piece is signed off. Its quotes cannot change.");
    const many = fake(world({ research_items: Array.from({ length: 23 }, (_, i) => fact(i + 1)) }));
    expect(await checkQuotes(many, "SI-0012", {})).toMatchObject({ not_checked_yet: expect.stringMatching(/^3 more quotes/) });
  });
});

describe("still accurate", () => {
  it("needs the yes, a signed-off piece and a short note (16, 18)", async () => {
    const db = fake(world());
    await expect(confirmStillAccurate(db, "SI-0012", "", false)).rejects.toThrow("Ask the writer first. On their yes, call again with writer_approved true.");
    await expect(confirmStillAccurate(db, "SI-0012", "x".repeat(1001), true)).rejects.toThrow(/at most 1000/);
    await expect(confirmStillAccurate(fake({ pieces: [piece(1, { stage: "outline" })] }), "SI-0012", "", true)).rejects.toThrow(/not signed off yet/);
    expect(db.rpcs).toEqual([]);
  });

  it("saves the note and gives the next date, also while a new version is unfinished (17, 18)", async () => {
    const db = fake({ pieces: [piece(1, { review_due_at: "2027-12-25" }), piece(2, { version: 2, stage: "writing" })] });
    expect(await confirmStillAccurate(db, "SI-0012 v1", " Figures checked ", true)).toMatchObject({ confirmed: true, version: 1, next_review: "2027-12-25" });
    expect(db.rpcs).toEqual([{ name: "mark_reviewed", args: { target_piece: id(1), note: "Figures checked" } }]);
  });

  it("points at the version that replaced it (18)", async () => {
    await expect(confirmStillAccurate(fake({ pieces: [piece(1), piece(2, { version: 2 })] }), "SI-0012 v1", "", true)).rejects.toThrow("v1 was replaced by v2. Confirm v2 instead.");
  });
});

describe("a new version", () => {
  const made = (name: string) => (name.endsWith("_piece") ? { data: id(9) } : undefined);

  it("says first what a correction means, and changes nothing (21, 25)", async () => {
    const db = fake(world({ pieces: [piece(1, { recipe: { contract: { mode: "full" }, checks: { contract: true, seo: true, customer_approval: true } } }), piece(5, { code: "LI-0004" })], piece_links: [{ from_piece: id(1), to_piece: id(5), kind: "split" }] }), made);
    const r = await revisePiece(db, "SI-0012", { kind: "correction", sections: [id(102)], leave_out: [id(201)] }, false);
    expect(r).toMatchObject({ revised: false, from_version: 1, new_version: 2, opened_sections: ["Section 2"], research_carried: 1, research_left_out: ["Fact 1"], sections_that_used_it: ["Section 1"],
      to_do: ["the sections that are opened", "the final scope check", "the SEO and GEO checks", "the customer's approval", "the sign-off"], made_from_this_piece: ["LI-0004 v1 (Piece 5)"] });
    expect(db.rpcs).toEqual([]);
  });

  it("starts the correction on the yes (22)", async () => {
    const db = fake(world(), made);
    expect(await revisePiece(db, "SI-0012", { kind: "correction", sections: [id(101)] }, true)).toMatchObject({ revised: true, id: id(9), new_version: 2 });
    expect(db.rpcs).toEqual([{ name: "correct_piece", args: { source_piece: id(1), open_sections: [id(101)], leave_out: [] } }]);
  });

  it("sends every copy of each fact that is kept in a full revision (26, 29)", async () => {
    const db = fake(world(), made);
    await revisePiece(db, "SI-0012", { kind: "full", leave_out: [id(202)] }, true);
    expect(db.rpcs.slice(1)).toEqual([{ name: "revise_piece", args: { source_piece: id(1), use_current_recipe: false, carry: [id(201), id(211)] } }]);
  });

  it("refuses what does not fit, before anything changes (24, 30)", async () => {
    const db = fake(world(), made);
    const go = (a: Parameters<typeof revisePiece>[2], on = db) => revisePiece(on, "SI-0012", a, true);
    await expect(go({ kind: "correction" })).rejects.toThrow("Name the sections to correct.");
    await expect(go({ kind: "correction", sections: [id(777)] })).rejects.toThrow(`Section ${id(777)} is not in SI-0012 v1. Nothing was changed.`);
    await expect(go({ kind: "correction", sections: [id(101)], leave_out: [id(203)] })).rejects.toThrow(/not an approved item/);
    await expect(go({ kind: "full", use_current_workflow: true })).rejects.toThrow("This piece has no format.");
    await expect(go({ kind: "full", sections: [id(101)] })).rejects.toThrow(/only for a correction/);
    const separate = fake(world({ pieces: [piece(1, { final_text: "Final" })] }), made);
    await expect(go({ kind: "correction", sections: [id(101)] }, separate)).rejects.toThrow("This piece was signed off with a separate final text. Start a full revision and compare the two.");
    expect([...db.rpcs, ...separate.rpcs]).toEqual([]);
    // With one section, that section is the one, and it starts from the final text.
    const one = fake(world({ pieces: [piece(1, { final_text: "Final" })], piece_sections: [S(1)] }), made);
    expect(await go({ kind: "correction" }, one)).toMatchObject({ revised: true, opened_sections: ["Section 1"], final_text: expect.stringContaining("starts from the separate final text") });
  });

  it("keeps to one open version, also when the database sees it first (31)", async () => {
    const busy = "v2 is in progress already. Finish it, or delete it in Writ. Nothing was changed.";
    const two = fake(world({ pieces: [piece(1), piece(2, { version: 2, stage: "contract" })] }));
    for (const name of ["SI-0012", "SI-0012 v1"]) await expect(revisePiece(two, name, { kind: "full" }, false)).rejects.toThrow(busy);
    await expect(revisePiece(fake(world(), () => ({ error: { message: "v2 is in progress already" } })), "SI-0012", { kind: "full" }, true)).rejects.toThrow(busy);
    await expect(revisePiece(fake({ pieces: [piece(1, { stage: "writing" })] }), "SI-0012", { kind: "full" }, true)).rejects.toThrow(/not signed off yet/);
  });

  it("says when a newer version exists (32)", async () => {
    const db = fake(world({ pieces: [piece(1), piece(2, { version: 2 })] }));
    expect(await revisePiece(db, "SI-0012 v1", { kind: "full" }, false)).toMatchObject({ new_version: 3, newer_version: "v2 is newer than v1. The new version will start from the text of v1." });
  });

  it("names the migration when it is missing (52), and the tool where a finished piece cannot change (51)", async () => {
    const old = fake(world(), () => ({ error: { code: "PGRST202", message: "Could not find the function" } }));
    await expect(revisePiece(old, "SI-0012", { kind: "correction", sections: [id(101)] }, true)).rejects.toThrow(/20261231000000_finished_pieces\.sql/);
    // The older revise_piece would run without the present rules, so it is never called.
    const before = fake(world(), (name) => (name === "revise_piece" ? { data: id(9) } : { error: { code: "PGRST202", message: "Could not find the function" } }));
    await expect(revisePiece(before, "SI-0012", { kind: "full" }, true)).rejects.toThrow(/20261231000000_finished_pieces\.sql/);
    expect(before.rpcs.map((x) => x.name)).toEqual(["repurpose_plan_basis"]);
    await expect(markSections(old, "SI-0012", [id(101)], "writing")).rejects.toThrow(/writ_revise_piece/);
  });

  it("names the pieces made from an earlier version after sign-off, and never fails it (35)", async () => {
    const pieces = [piece(1), piece(2, { version: 2 }), piece(5, { code: "LI-0004" }), piece(6, { code: "LI-0005" })];
    const db = fake({ pieces, piece_links: [{ from_piece: id(1), to_piece: id(2), kind: "revision" }, { from_piece: id(1), to_piece: id(5), kind: "split" }, { from_piece: id(1), to_piece: id(6), kind: "split" }] });
    expect(await madeFromEarlier(db, await findPiece(db, "SI-0012"))).toBe("Made from an earlier version: LI-0004, LI-0005. Offer to check them.");
    expect(await madeFromEarlier(db, await findPiece(db, "SI-0012 v1"))).toBeNull();
    expect(await madeFromEarlier({ from: () => { throw new Error("down"); } } as unknown as SupabaseClient, piece(2, { version: 2 }) as never)).toMatch(/could not look up/);
  });
});

describe("repurposing", () => {
  const formats = [{ id: id(80), company_id: "c1", name: "LinkedIn post", description: "", recipe: { outline: { mode: "off" } } }, { id: id(81), company_id: "c1", name: "Guide", description: "", recipe: { outline: { mode: "free" } } }];
  const plans = (more: Record<string, Row[]> = {}) => fake(world({ pieces: [piece(1), piece(3, { code: "SI-0013" }), piece(4, { code: "BE-0001", company_id: "c2" })], companies: [{ id: "c1", name: "Acme" }, { id: "c2", name: "Beta" }], formats, context_documents: [], ...more }),
    (name) => (name === "repurpose_plan_basis" ? { data: "b1" } : name === "create_from_plan" ? { data: [id(3)] } : undefined));
  const split = { sources: ["SI-0012"], shape: "split" as const, format: "LinkedIn post", entries: [{ heading: " One ", research: [id(201)] }] };

  it("saves the plan in the shape of the web app, and makes no piece (42)", async () => {
    const db = plans();
    const r = await saveRepurposePlan(db, split);
    expect(r).toMatchObject({ plan_id: id(900), basis: "b1", sources: ["SI-0012 v1 (Piece 1)"], plan: { entries: [{ heading: "One", research: [{ id: id(201), statement: "Fact 1" }] }] } });
    expect(db.tables.repurpose_plans[0]).toMatchObject({ company_id: "c1", shape: "split", target_format_id: id(80), source_piece_ids: [id(1)], instructions: "", created_by: "u1",
      proposal: { entries: [{ heading: "One", angle: "", notes: "", item_ids: [id(201)], sections: [] }], not_translated: [], gaps: [] } });
    expect(db.rpcs.map((x) => x.name)).toEqual(["repurpose_plan_basis"]);
  });

  it("changes a saved plan, but not its sources (36)", async () => {
    const db = plans();
    await saveRepurposePlan(db, { ...split, instructions: "Short" });
    expect((await saveRepurposePlan(db, { plan_id: id(900), entries: [{ heading: "Two" }], gaps: ["G"] })).plan).toMatchObject({ instructions: "Short", gaps: ["G"] });
    // A list that is left out stays; an empty one clears it.
    expect((await saveRepurposePlan(db, { plan_id: id(900), entries: [{ heading: "Two" }] })).plan.gaps).toEqual(["G"]);
    expect((await saveRepurposePlan(db, { plan_id: id(900), entries: [{ heading: "Two" }], gaps: [] })).plan.gaps).toEqual([]);
    await saveRepurposePlan(db, { plan_id: id(900), entries: [{ heading: "Two" }], gaps: ["G"] });
    expect(db.tables.repurpose_plans).toHaveLength(1);
    expect(db.tables.repurpose_plans[0]).toMatchObject({ instructions: "Short", proposal: { entries: [{ heading: "Two" }], gaps: ["G"] } });
    await expect(saveRepurposePlan(db, { ...split, plan_id: id(900) })).rejects.toThrow(/cannot change/);
  });

  it("refuses the wrong number of sources, and sources that do not fit (37, 38)", async () => {
    const db = plans();
    const go = (a: Partial<Parameters<typeof saveRepurposePlan>[1]>) => saveRepurposePlan(db, { ...split, ...a });
    await expect(go({ sources: ["SI-0012", "SI-0013"] })).rejects.toThrow("Split and adapt take one source piece.");
    await expect(go({ shape: "combine", sources: ["SI-0012", "SI-0012 v1"] })).rejects.toThrow("Combine takes at least two source pieces.");
    await expect(go({ shape: "combine", sources: ["SI-0012", "BE-0001"] })).rejects.toThrow("BE-0001 v1 belongs to another company than SI-0012 v1.");
    await expect(saveRepurposePlan(plans({ pieces: [piece(1, { stage: "writing" })] }), split)).rejects.toThrow("SI-0012 v1 is not signed off (it is at writing).");
    await expect(go({ format: undefined })).rejects.toThrow(/Give sources, shape and format/);
    expect(db.tables.repurpose_plans).toBeUndefined();
    const newer = await saveRepurposePlan(plans({ pieces: [piece(1), piece(2, { version: 2 })] }), { ...split, sources: ["SI-0012 v1"] });
    expect(newer.newer_versions).toEqual([expect.stringContaining("SI-0012 v1 has a newer signed-off version, v2")]);
  });

  it("refuses entries that do not fit (39 to 41)", async () => {
    const db = plans();
    const go = (entries: Parameters<typeof saveRepurposePlan>[1]["entries"], more = {}) => saveRepurposePlan(db, { ...split, ...more, entries });
    await expect(go([])).rejects.toThrow(/no pieces/);
    await expect(go([{ heading: " " }])).rejects.toThrow(/Entry 1: the heading must be 1 to 200/);
    await expect(go(Array.from({ length: 11 }, () => ({ heading: "H" })))).rejects.toThrow(/at most 10/);
    await expect(go([{ heading: "A" }, { heading: "B" }], { shape: "adapt" })).rejects.toThrow(/exactly one piece/);
    await expect(go([{ heading: "A", research: [id(203)] }])).rejects.toThrow(`Entry 1: ${id(203)} is not an approved research item of a source piece. Nothing was saved.`);
    await expect(go([{ heading: "A", sections: [{ heading: "S" }] }])).rejects.toThrow("LinkedIn post has no sections. Leave them out.");
    expect(db.tables.repurpose_plans).toBeUndefined();
    await expect(go([{ heading: "A", sections: [{ heading: "S" }] }], { format: "Guide", shape: "adapt" })).resolves.toMatchObject({ plan: { entries: [{ sections: [{ heading: "S", purpose: "" }] }] } });
  });

  it("creates exactly the saved plan, on the yes (44, 45, 50)", async () => {
    const db = plans();
    await saveRepurposePlan(db, split);
    await expect(createFromPlan(db, id(900), "b1", false)).rejects.toThrow("Ask the writer first.");
    expect(await createFromPlan(db, id(900), "b1", true)).toMatchObject({ created: [{ code: "SI-0013", title: "Piece 3", next_step: "done" }] });
    expect(db.rpcs.filter((x) => x.name === "create_from_plan")).toEqual([{ name: "create_from_plan", args: { plan: id(900), entries: [{ heading: "One", angle: "", notes: "", item_ids: [id(201)], sections: [] }], expected_basis: "b1" } }]);
  });

  it("says why nothing was created (45, 46, 48)", async () => {
    const draft = { id: id(900), company_id: "c1", shape: "split", target_format_id: id(80), source_piece_ids: [id(1)], instructions: "", status: "draft", created_pieces: [] as string[], proposal: { entries: [{ heading: "One" }] } };
    const says = (message: string) => createFromPlan(fake(world({ repurpose_plans: [draft] }), () => ({ error: { message } })), id(900), "b", true);
    await expect(says("the plan changed after it was read")).rejects.toThrow("The plan changed after you read it. Nothing was created. Save it again, show the writer, and ask again.");
    await expect(says("a source piece of this plan no longer exists")).rejects.toThrow("A source piece of this plan no longer exists. Nothing was created.");
    const used = fake(world({ pieces: [piece(5, { code: "LI-0004" }), piece(6, { code: "LI-0005" })], repurpose_plans: [{ ...draft, status: "created", created_pieces: [id(6), id(5)] }] }));
    await expect(createFromPlan(used, id(900), "b", true)).rejects.toThrow("This plan was used already. It made LI-0004, LI-0005.");
    expect(used.rpcs).toEqual([]);
  });
});
