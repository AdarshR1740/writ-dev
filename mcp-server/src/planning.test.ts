import { beforeEach, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addCheckedResearch, checkQuotes, getContextDocuments, getResearch, getSection, getSignOff, noteReadPiece, reopenStep, saveContextDocument, saveOutline, saveScope, updateBrief } from "./writ.js";

// The numbers in brackets are the acceptance criteria of docs/specs/mcp-planning.md.
const id = (n: number) => `22222222-2222-4222-8222-${String(n).padStart(12, "0")}`;
type Row = Record<string, unknown>;
type Answer = { data: unknown; error: unknown };
const P = id(1);
let client = 0;
let me = "";
beforeEach(() => { client += 1; me = `ai-test-${client}`; });

const FREE = { contract: { mode: "full" }, research: { enabled: true }, outline: { mode: "free" }, sections: { research: true } };
const piece = (more: Row = {}) => ({ id: P, code: "SI-0001", title: "T", topic: "Old", primary_keyword: "", goal: "", audience_notes: "", stage: "writing", company_id: "c1", format_id: null, outline_confirmed_at: "2026-01-01", recipe: FREE, ...more });
const item = (n: number, more: Row = {}) => ({ id: id(100 + n), piece_id: P, scope: "piece", section_key: null, statement: `Fact ${n}`, quote: `the exact words ${n}`, source_type: "web", quote_status: "unverified", quote_check: null, status: "unreviewed", sources: { url: `https://example.com/${n}`, title: "S" }, ...more });

/** A small database in memory with locks and step versions. `rpc` answers the functions under test, `fn` the edge function. */
function fake(tables: Record<string, Row[]>, opts: { rpc?: (name: string, args: Row) => Answer | undefined; fn?: (body: { items: string[] }) => Answer | Promise<Answer> } = {}) {
  const versions: Record<string, string> = { scope: "1", research: "1", outline: "1" };
  const rpcs: { name: string; args: Row }[] = [];
  const invoked: { name: string; body: { items: string[]; seconds: number } }[] = [];
  const writes: { table: string; value: Row }[] = [];
  const db = {
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from(table: string) {
      const tests: ((r: Row) => boolean)[] = [];
      let patch: Row | null = null;
      let one = false;
      const run = () => {
        const all = table === "step_versions" ? Object.entries(versions).map(([scope, version]) => ({ scope, version, changed_by_label: "Bob" })) : tables[table] ?? [];
        const hit = all.filter((r) => tests.every((f) => f(r)));
        if (patch) { writes.push({ table, value: patch }); for (const r of hit) Object.assign(r, patch); }
        return { data: one ? hit[0] ?? null : hit, error: null };
      };
      const q: Record<string, unknown> = {};
      const has = (k: string) => (r: Row) => k in r;
      Object.assign(q, {
        select: () => q, order: () => q, limit: () => q, gt: () => q,
        eq: (k: string, v: unknown) => { tests.push((r) => !has(k)(r) || r[k] === v); return q; },
        ilike: (k: string, v: string) => { tests.push((r) => String(r[k]).toLowerCase() === v.toLowerCase()); return q; },
        is: (k: string, v: unknown) => { tests.push((r) => (r[k] ?? null) === v); return q; },
        in: (k: string, v: unknown[]) => { tests.push((r) => v.includes(r[k])); return q; },
        update: (v: Row) => { patch = v; return q; },
        maybeSingle: () => { one = true; return q; },
        then: (res: (v: unknown) => void) => res(run()),
      });
      return q;
    },
    rpc: async (name: string, args: Row) => {
      if (name === "acquire_lock") return { data: { ok: true, token: "t" }, error: null };
      if (name === "release_lock") return { data: null, error: null };
      rpcs.push({ name, args });
      return opts.rpc?.(name, args) ?? { data: null, error: null };
    },
    functions: { invoke: async (name: string, o: { body: { items: string[]; seconds: number } }) => {
      invoked.push({ name, body: o.body });
      return opts.fn?.(o.body) ?? { data: { results: o.body.items.map((x) => ({ item: x, result: "found" })) }, error: null };
    } },
  } as unknown as SupabaseClient;
  return { db, tables, versions, rpcs, invoked, writes };
}
const answers = (by: Record<string, string>, reason?: string) => (body: { items: string[] }) =>
  ({ data: { results: body.items.filter((x) => by[x]).map((x) => ({ item: x, result: by[x], ...(reason && by[x] === "page_unread" ? { reason } : {}) })) }, error: null });

describe("writ_add_research: quotes of links", () => {
  const add = (rows: Row[]) => (name: string) => (name === "add_research_findings" ? { data: { added: rows.length, item_ids: rows.map((r) => r.id) }, error: null } : undefined);
  const finding = (n: number) => ({ url: `https://example.com/${n}`, statement: `Fact ${n}`, quote: "q", source_type: "web" });

  it("gives a result for each finding with a link, with Writ's reason (9, 10)", async () => {
    const rows = [item(1), item(2), item(3), item(4, { quote: "" }), item(5, { source_type: "card", sources: null })];
    const { db, invoked } = fake({ pieces: [piece({ stage: "research" })], research_items: rows }, { rpc: add(rows), fn: answers({ [id(101)]: "found", [id(102)]: "not_found", [id(103)]: "page_unread" }, "The site answered 403.") });
    const r = await addCheckedResearch(db, "SI-0001", [1, 2, 3, 4].map(finding)) as { quotes: { quote_check: string; says: string }[]; quotes_note: string };
    expect(r.quotes.map((q) => q.quote_check)).toEqual(["found", "not_found", "page_unread", "no_quote"]);
    expect(r.quotes[2].says).toBe("Writ could not read the page: The site answered 403.");
    expect(r.quotes_note).toMatch(/1 quote was not found: read the page again/);
    expect(r.quotes_note).toMatch(/does not prove that the statement is right/);
    expect(invoked.map((c) => [c.name, c.body.items])).toEqual([["check-quotes", [id(101), id(102), id(103)]]]);
  });

  it("asks for at most five pages in one call, and says what was not reached (7)", async () => {
    const rows = Array.from({ length: 12 }, (_, i) => item(i + 1));
    const { db, invoked } = fake({ pieces: [piece({ stage: "research" })], research_items: rows }, { rpc: add(rows), fn: (b) => ({ data: { results: b.items.map((x) => ({ item: x, result: x === id(112) || x === id(111) ? "not_checked" : "found" })) }, error: null }) });
    const r = await addCheckedResearch(db, "SI-0001", rows.map((_, i) => finding(i + 1))) as { quotes_note: string };
    expect(invoked.map((c) => c.body.items.length)).toEqual([5, 5, 2]);
    expect(invoked.every((c) => c.body.seconds <= 40)).toBe(true);
    expect(r.quotes_note).toContain("2 quotes were not checked in time. Call writ_check_quotes for them.");
  });

  it("keeps the findings when the check fails (8)", async () => {
    const rows = [item(1)];
    for (const fn of [() => ({ data: null, error: { context: new Response("{}", { status: 404 }) } }), () => { throw new Error("network"); }]) {
      const { db } = fake({ pieces: [piece({ stage: "research" })], research_items: rows }, { rpc: add(rows), fn });
      const r = await addCheckedResearch(db, "SI-0001", [finding(1)]) as { added: number; quotes_note: string };
      expect(r.added).toBe(1);
      expect(r.quotes_note).toMatch(/^The findings are saved, but Writ could not check their quotes\. Try writ_check_quotes later\./);
    }
  });

  it("asks for nothing when no finding has a link", async () => {
    const rows = [item(1, { source_type: "card", sources: null })];
    const { db, invoked } = fake({ pieces: [piece({ stage: "research" })], research_items: rows }, { rpc: add(rows) });
    expect(await addCheckedResearch(db, "SI-0001", [{ card_id: id(9) }])).not.toHaveProperty("quotes");
    expect(invoked).toEqual([]);
  });
});

describe("checkQuotes", () => {
  it("without ids, takes unverified quotes with a link, each quote once (11)", async () => {
    const rows = [item(1), item(1, { id: id(150), scope: "section" }), item(2, { quote_status: "verified" }), item(3, { quote: " " }), item(4, { sources: { url: null } }), item(5)];
    const { db, invoked } = fake({ pieces: [piece()], research_items: rows });
    await checkQuotes(db, "SI-0001", {}, me);
    expect(invoked[0].body.items).toEqual([id(101), id(105)]);
    const none = fake({ pieces: [piece()], research_items: [] });
    expect((await checkQuotes(none.db, "SI-0001", {}, me)).quotes_note).toMatch(/no quote to check/);
  });

  it("refuses a signed-off piece, too many items and an item of another piece (11, 16)", async () => {
    const { db, invoked } = fake({ pieces: [piece({ stage: "done" })] });
    await expect(checkQuotes(db, "SI-0001", {}, me)).rejects.toThrow("This piece is signed off. Nothing was checked.");
    const open = fake({ pieces: [piece()], research_items: [item(1, { piece_id: id(2) })] });
    await expect(checkQuotes(open.db, "SI-0001", { items: [id(101)] }, me)).rejects.toThrow(/Not found in SI-0001/);
    await expect(checkQuotes(open.db, "SI-0001", { items: Array.from({ length: 21 }, (_, i) => id(i)) }, me)).rejects.toThrow(/at most 20/);
    expect([...invoked, ...open.invoked]).toEqual([]);
  });

  it("corrects a quote and then checks it, and needs the yes for an approved item (12)", async () => {
    const rows = [item(1), item(2)];
    const ok = fake({ pieces: [piece()], research_items: rows });
    await noteReadPiece(ok.db, me, "SI-0001", ["research"]);
    const r = await checkQuotes(ok.db, "SI-0001", { corrections: [{ item: id(101), quote: " new words " }] }, me);
    expect(ok.rpcs).toEqual([{ name: "correct_quote", args: { item: id(101), new_quote: "new words", writer_approved: false } }]);
    expect(r).toMatchObject({ corrected: 1, quotes: [{ item: id(101), quote_check: "found" }] });
    let n = 0;
    const no = fake({ pieces: [piece()], research_items: rows }, { rpc: () => (++n === 1 ? undefined : { data: null, error: { message: "this item is approved" } }) });
    await noteReadPiece(no.db, me, "SI-0001", ["research"]);
    await expect(checkQuotes(no.db, "SI-0001", { corrections: [{ item: id(101), quote: "a" }, { item: id(102), quote: "b" }] }, me))
      .rejects.toThrow(`Stopped at item ${id(102)}: This item is approved. Show the writer the corrected quote, and on their yes call again with writer_approved true. 1 earlier correction was saved, and not checked yet.`);
    expect(no.invoked).toEqual([]);
  });

  it("does not correct research that changed after it was read (12)", async () => {
    const f = fake({ pieces: [piece()], research_items: [item(1)] });
    await noteReadPiece(f.db, me, "SI-0001", ["research"]);
    f.versions.research = "2";
    await expect(checkQuotes(f.db, "SI-0001", { corrections: [{ item: id(101), quote: "a" }] }, me)).rejects.toThrow(/Bob changed the research/);
    expect(f.rpcs).toEqual([]);
  });
});

describe("what research gives back (17)", () => {
  const rows = [item(1, { status: "approved", scope: "section", section_key: id(50), quote_status: "verified", quote_check: "found", quote_checked_at: "2026-12-25" }), item(2, { status: "approved", scope: "section", section_key: id(50), quote_check: "not_found" }), item(3, { status: "approved", scope: "section", section_key: id(50), quote_status: "cited" })];
  it("lists the result, and gives a section only the quotes that were seen", async () => {
    const sec = { id: id(50), piece_id: P, position: 1, heading: "H", purpose: "", status: "writing", content: "", ai_draft: null, points: null, brief: null, structure: null, expectation_ids: [] };
    const { db } = fake({ pieces: [piece()], research_items: rows, piece_sections: [sec], piece_contracts: [] });
    expect((await getResearch(db, "SI-0001", id(50))).items.map((i) => (i as { quote_check?: string }).quote_check)).toEqual(["found", "not_found", undefined]);
    expect((await getSection(db, id(50))).approved_research.map((r) => (r as { quote?: string }).quote)).toEqual(["the exact words 1", undefined, "the exact words 3"]);
  });
});

describe("reopenStep", () => {
  const sections = [{ piece_id: P, heading: "A", status: "written", content: "Text" }, { piece_id: P, heading: "B", status: "writing", content: " " }];
  it("first says what it affects, and changes nothing (20)", async () => {
    const { db, rpcs } = fake({ pieces: [piece()], piece_sections: sections });
    expect(await reopenStep(db, "SI-0001", "scope", false, me)).toMatchObject({
      reopened: false, confirm_again: ["scope", "research", "outline"], sections_with_text: 1, sections_marked_written: 1,
      kept: "Nothing is deleted: the scope, research and text stay.",
    });
    expect(rpcs).toEqual([]);
    const early = fake({ pieces: [piece({ stage: "research", outline_confirmed_at: null })], piece_sections: [] });
    expect(await reopenStep(early.db, "SI-0001", "scope", false, me)).toMatchObject({ confirm_again: ["scope"] });
  });

  it("opens it on the yes, after the first call (21, 22)", async () => {
    const f = fake({ pieces: [piece()], piece_sections: sections }, { rpc: () => ({ data: "contract", error: null }) });
    await expect(reopenStep(f.db, "SI-0001", "scope", true, me)).rejects.toThrow(/have not read/);
    await reopenStep(f.db, "SI-0001", "scope", false, me);
    expect(await reopenStep(f.db, "SI-0001", "scope", true, me)).toMatchObject({ reopened: true, stage: "scope" });
    expect(f.rpcs).toEqual([{ name: "reopen_step", args: { target_piece: P, step: "scope" } }]);
  });

  it("refuses when a step changed in between (22)", async () => {
    for (const step of ["scope", "research", "outline"]) {
      const f = fake({ pieces: [piece()], piece_sections: sections });
      await reopenStep(f.db, "SI-0001", "scope", false, me);
      f.versions[step] = "2";
      await expect(reopenStep(f.db, "SI-0001", "scope", true, me)).rejects.toThrow(`Bob changed the ${step}`);
      expect(f.rpcs).toEqual([]);
    }
  });

  it("says why a step cannot be opened (24)", async () => {
    const cases: [Row, "scope" | "research" | "outline", string][] = [
      [{ stage: "research" }, "research", "The research is open already."], [{ stage: "contract" }, "research", "This piece is still at the scope."],
      [{ recipe: { ...FREE, outline: { mode: "off" } } }, "outline", "This format has no outline step."], [{ stage: "done" }, "scope", "This piece is signed off. To change it, start a new version in Writ."],
      [{ recipe: { ...FREE, outline: { mode: "off" } } }, "scope", "This piece has text, and its format has no outline to go back to."],
    ];
    for (const [more, step, why] of cases) {
      const f = fake({ pieces: [piece(more)], piece_sections: sections });
      await expect(reopenStep(f.db, "SI-0001", step, false, me)).rejects.toThrow(why);
    }
  });

  it("passes on who is editing (23)", async () => {
    const f = fake({ pieces: [piece()], piece_sections: sections }, { rpc: () => ({ data: null, error: { message: "edit_locked: Bob is editing this section (since 10:00 UTC)" } }) });
    await reopenStep(f.db, "SI-0001", "scope", false, me);
    await expect(reopenStep(f.db, "SI-0001", "scope", true, me)).rejects.toThrow("Nothing was changed: Bob is editing this section (since 10:00 UTC).");
  });
});

describe("after going back", () => {
  it("a point with the same words keeps its id, and sections that lost one are named (25)", async () => {
    const f = fake({ pieces: [piece({ stage: "contract" })], piece_contracts: [{ piece_id: P, expectations: [{ id: "e1", text: "How it works" }, { id: "e2", text: "What it costs" }] }],
      piece_sections: [{ piece_id: P, heading: "Works", expectation_ids: ["e1"] }, { piece_id: P, heading: "Costs", expectation_ids: ["e2"] }] });
    const r = await saveScope(f.db, "SI-0001", "Why?", ["A new point", "how it  works"]);
    const saved = (f.writes[0].value as { expectations: { id: string; text: string }[] }).expectations;
    expect(saved[1]).toEqual({ id: "e1", text: "how it  works" });
    expect(["e1", "e2"]).not.toContain(saved[0].id);
    expect(r).toMatchObject({ sections_that_lost_a_point: ["Costs"] });
  });

  it("an outline does not delete written sections without the yes (26)", async () => {
    const tables = { pieces: [piece({ stage: "outline", outline_confirmed_at: null })], piece_contracts: [], piece_sections: [] };
    const no = fake(tables, { rpc: () => ({ data: null, error: { message: 'this outline leaves out sections that would be deleted for good: "Pricing" (420 words, 3 research items)' } }) });
    await expect(saveOutline(no.db, "SI-0001", [{ heading: "A" }])).rejects.toThrow('Nothing was saved. This outline leaves out sections that would be deleted for good: "Pricing" (420 words, 3 research items). Send their ids to keep them.');
    expect(no.rpcs[0].args.remove_sections).toBe(false);
    const yes = fake(tables);
    await saveOutline(yes.db, "SI-0001", [{ heading: "A" }], undefined, true);
    expect(yes.rpcs[0].args.remove_sections).toBe(true);
  });

  it("sign-off says when the scope changed after the final check (27)", async () => {
    const look = async (confirmed_at: string) => (await getSignOff(fake({
      pieces: [piece({ final_check: { checked_at: "2026-02-02", basis: "b", results: [] } })], companies: [{ id: "c1", editorial_record: false }], piece_contracts: [{ piece_id: P, confirmed_at }], piece_sections: [], research_items: [], edit_locks: [],
    }, { rpc: (n) => ({ data: n === "piece_text_basis" ? "b" : true, error: null }) }).db, "SI-0001", me)).worth_a_look;
    expect(await look("2026-03-03")).toContain("The scope changed after the final scope check. Offer to run it again.");
    expect(await look("2026-01-01")).toEqual([]);
  });
});

describe("updateBrief", () => {
  const open = { stage: "outline", outline_confirmed_at: null };
  it("sends only the given fields, and says what was made for the old brief (29, 36)", async () => {
    const f = fake({ pieces: [piece(open)], piece_contracts: [{ piece_id: P, confirmed_at: "2026-01-01" }], research_items: [item(1, { status: "approved" }), item(2)], piece_sections: [{ piece_id: P, content: "x" }, { piece_id: P, content: "" }] }, { rpc: () => ({ data: ["goal", "keyword"], error: null }) });
    await noteReadPiece(f.db, me, "SI-0001");
    const r = await updateBrief(f.db, "SI-0001", { goal: " New ", keyword: "" }, me);
    expect(f.rpcs).toEqual([{ name: "update_brief", args: { target_piece: P, changes: { goal: "New", keyword: "" } } }]);
    expect(r).toMatchObject({ changed: ["goal", "keyword"], made_for_the_old_brief: { scope_confirmed: true, approved_research: 1, sections: 2, sections_with_text: 1 } });
  });

  it("refuses wrong values, a signed-off piece and a confirmed outline (29 to 32)", async () => {
    const f = fake({ pieces: [piece(open)] }, { rpc: () => ({ data: null, error: { message: "the outline is confirmed; reopen it first" } }) });
    await noteReadPiece(f.db, me, "SI-0001");
    await expect(updateBrief(f.db, "SI-0001", {}, me)).rejects.toThrow(/at least one field/);
    await expect(updateBrief(f.db, "SI-0001", { title: " " }, me)).rejects.toThrow("The title cannot be empty.");
    await expect(updateBrief(f.db, "SI-0001", { cta: "x".repeat(501) }, me)).rejects.toThrow(/500/);
    expect(f.rpcs).toEqual([]);
    await expect(updateBrief(f.db, "SI-0001", { goal: "x" }, me)).rejects.toThrow("The outline is confirmed. Reopen it first with writ_reopen_step, on the writer's yes.");
    await expect(updateBrief(fake({ pieces: [piece({ stage: "done" })] }).db, "SI-0001", { goal: "x" }, me)).rejects.toThrow(/signed off/);
  });

  it("minds only the steps that it changes (34)", async () => {
    const f = fake({ pieces: [piece(open)] }, { rpc: () => ({ data: [], error: null }) });
    await noteReadPiece(f.db, me, "SI-0001");
    f.versions.scope = "2";
    await expect(updateBrief(f.db, "SI-0001", { goal: "x", title: "y" }, me)).rejects.toThrow(/Bob changed the scope/);
    expect(await updateBrief(f.db, "SI-0001", { keyword: "x" }, me)).toMatchObject({ note: "Nothing changed." });
  });
});

describe("style profiles", () => {
  const make = (content = "") => fake({
    companies: [{ id: "c1", name: "Acme" }], pieces: [], formats: [{ id: "f1", company_id: "c1", name: "Blog", description: "" }, { id: "f2", company_id: "c1", name: "Post", description: "" }],
    context_documents: [{ id: "d0", company_id: "c1", kind: "icp", format_id: null, content: "Buyers", version: 1 }, { id: "d1", company_id: "c1", kind: "format_profile", format_id: "f1", content, version: 3 }, { id: "d2", company_id: "c1", kind: "format_profile", format_id: "f2", content: "Short lines", version: 1 }],
    document_proposals: [],
  });
  it("saves one for the named format only (37)", async () => {
    const f = make();
    expect(await saveContextDocument(f.db, { kind: "format_profile", format: "blog", content: " Long. " })).toMatchObject({ saved: true, kind: "format_profile", format: "Blog" });
    expect(f.tables.context_documents.map((d) => d.content)).toEqual(["Buyers", "Long.", "Short lines"]);
    await expect(saveContextDocument(f.db, { kind: "format_profile", content: "x" })).rejects.toThrow("Name the format this style profile is for.");
    await expect(saveContextDocument(f.db, { kind: "format_profile", format: "Memo", content: "x" })).rejects.toThrow(/Formats: Blog, Post/);
    await expect(saveContextDocument(f.db, { kind: "icp", format: "Blog", content: "x" })).rejects.toThrow(/only for kind format_profile/);
  });
  it("does not replace one without the yes (38)", async () => {
    const f = make("Old words");
    await expect(saveContextDocument(f.db, { kind: "format_profile", format: "Blog", content: "x" })).rejects.toThrow(/already has 2 words/);
    expect(await saveContextDocument(f.db, { kind: "format_profile", format: "Blog", content: "x", replace: true })).toMatchObject({ replaced: true });
  });
  it("lists them, with the text of the one that is asked for (39)", async () => {
    const { db } = make();
    expect((await getContextDocuments(db)).format_profiles).toEqual([{ name: "Blog", id: "f1", filled: false, words: 0 }, { name: "Post", id: "f2", filled: true, words: 2 }]);
    const one = await getContextDocuments(db, undefined, "Post");
    expect(one.format_profiles[1]).toMatchObject({ content: "Short lines" });
    expect(one.documents[0]).toMatchObject({ kind: "icp", content: "Buyers" });
  });
});
