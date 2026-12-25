import { beforeEach, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSignOff, markSections, noteReadSection, recordCustomerApproval, saveFinalChecks, signOff } from "./writ.js";

const PIECE = "11111111-1111-4111-8111-111111111111";
const S1 = "aaaaaaaa-0000-4000-8000-000000000001";
const S2 = "aaaaaaaa-0000-4000-8000-000000000002";
const ME = "ai-me";

interface World {
  piece: Record<string, unknown>; company: Record<string, unknown>; sections: Record<string, unknown>[]; items: Record<string, unknown>[];
  locks: Record<string, unknown>[]; versions: Record<string, string>; editor: boolean; basis: string; rpcError: Record<string, string>;
}
let w: World;
let rpcs: { fn: string; args: Record<string, unknown> }[];
let updates: { table: string; patch: Record<string, unknown> }[];

const recipe = (over: Record<string, unknown> = {}, signoff: Record<string, unknown> = { required: true }) =>
  ({ contract: { mode: "full" }, checks: { contract: true, customer_approval: false, ...over }, signoff });
const checked = { checked_at: "t", basis: "b1", results: [{ text: "Explain", status: "met" }, { text: "Compare", status: "partly", gap: "No figures." }] };

/** A small stand-in for the database: one piece, its sections, and the calls that were made. */
const db = {
  rpc: async (fn: string, args: Record<string, unknown>) => {
    rpcs.push({ fn, args });
    if (w.rpcError[fn]) return { data: null, error: { message: w.rpcError[fn] } };
    if (fn === "acquire_lock") return { data: { ok: true, token: "t" }, error: null };
    if (fn === "piece_text_basis") return { data: w.basis, error: null };
    if (fn === "is_editor") return { data: w.editor, error: null };
    return { data: null, error: null };
  },
  from(table: string) {
    const eq: Record<string, unknown> = {};
    let patch: Record<string, unknown> | null = null;
    const rows = (): Record<string, unknown>[] => {
      if (table === "pieces") return [w.piece];
      if (table === "companies") return [w.company];
      if (table === "piece_contracts") return [{ expectations: [{ id: "e1", text: "Explain" }] }];
      if (table === "research_items") return w.items;
      if (table === "edit_locks") return w.locks;
      if (table === "step_versions") return [{ version: w.versions[String(eq.section_id)] ?? "v1", changed_by_label: "Priya", changed_by_client: null }];
      return w.sections.filter((s) => (eq.id === undefined || s.id === eq.id) && (eq.status === undefined || s.status === eq.status));
    };
    const q: Record<string, unknown> = {};
    const result = () => { const data = rows(); if (patch) updates.push({ table, patch }); return { data, error: null }; };
    Object.assign(q, {
      select: () => q, order: () => q, gt: () => q, limit: () => q, or: () => q, ilike: () => q,
      eq: (k: string, v: unknown) => { eq[k] = v; return q; },
      update: (p: Record<string, unknown>) => { patch = p; return q; },
      maybeSingle: async () => { const r = result(); return { data: r.data[0] ?? null, error: null }; },
      then: (resolve: (v: unknown) => void) => resolve(result()),
    });
    return q;
  },
} as unknown as SupabaseClient;

const called = (fn: string) => rpcs.filter((r) => r.fn === fn).map((r) => r.args);
let run = 0;
beforeEach(() => {
  run += 1;
  rpcs = [];
  updates = [];
  w = {
    piece: { id: PIECE, code: "SI-0001", title: "Pilots", stage: "writing", company_id: "c1", recipe: recipe(), final_check: checked, seo_geo_final: null, customer_approval: null, signed_off_at: null },
    company: { editorial_record: false },
    sections: [
      { id: S1, piece_id: PIECE, position: 1, level: 2, heading: "One", status: "written", content: "First text.", ai_draft: "First text." },
      { id: S2, piece_id: PIECE, position: 2, level: 2, heading: "Two", status: "written", content: "Second text.", ai_draft: null },
    ],
    items: [{ status: "approved", statement: "Costs fell." }, { status: "approved", statement: "Costs fell." }, { status: "rejected", statement: "No." }], locks: [], versions: {}, editor: false, basis: "b1", rpcError: {},
  };
});
/** A connection that has read nothing yet: what is read is remembered per connection. */
const me = () => `${ME}-${run}`;

describe("markSections", () => {
  beforeEach(() => { for (const s of w.sections) s.status = "writing"; });

  it("marks the sections that the writer approved, and says what is left", async () => {
    await noteReadSection(db, me(), S1);
    const r = await markSections(db, "SI-0001", [S1], "written", me());
    expect(r).toEqual({ status: "written", marked: ["One"], still_to_write: ["Two"] });
    expect(called("complete_section")).toEqual([{ target_section: S1 }]);
  });

  it("leaves a section alone that changed after it was read, and still marks the others", async () => {
    await noteReadSection(db, me(), S1);
    await noteReadSection(db, me(), S2);
    w.versions[S1] = "v2";
    const r = await markSections(db, "SI-0001", [S1, S2], "written", me());
    expect(r.marked).toEqual(["Two"]);
    expect(r.not_marked).toEqual([{ section: "One", why: expect.stringMatching(/Priya changed the section/) }]);
    expect(called("complete_section")).toEqual([{ target_section: S2 }]);
  });

  it("does not mark a section that was never read", async () => {
    await expect(markSections(db, "SI-0001", [S1], "written", me())).rejects.toThrow(/Nothing was changed\. One: You have not read the section/);
    expect(called("complete_section")).toEqual([]);
  });

  it("tells sections with the same heading apart", async () => {
    w.sections[1].heading = "One";
    await noteReadSection(db, me(), S1);
    expect((await markSections(db, "SI-0001", [S1, S2], "written", me())).still_to_write).toEqual(["One"]);
  });

  it("explains a refusal of the database", async () => {
    await noteReadSection(db, me(), S1);
    w.rpcError.complete_section = "confirm the brief first";
    await expect(markSections(db, "SI-0001", [S1], "written", me())).rejects.toThrow(/save its talking points first/);
  });

  it("opens a written section again, and no other kind", async () => {
    w.sections[0].status = "written";
    await noteReadSection(db, me(), S1);
    const r = await markSections(db, "SI-0001", [S1], "writing", me());
    expect(r).toMatchObject({ status: "writing", marked: ["One"], still_to_write: ["One", "Two"] });
    expect(updates).toEqual([{ table: "piece_sections", patch: { status: "writing" } }]);
    w.sections[1].status = "research";
    await expect(markSections(db, "SI-0001", [S2], "writing", me())).rejects.toThrow(/not marked as written/);
  });

  it("changes nothing in a signed-off piece, or before writing", async () => {
    w.piece.stage = "done";
    await expect(markSections(db, "SI-0001", [S1], "writing", me())).rejects.toThrow(/signed off/);
    w.piece.stage = "outline";
    await expect(markSections(db, "SI-0001", [S1], "written", me())).rejects.toThrow(/outline must be confirmed/);
    await expect(markSections(db, "SI-0001", ["x"], "written", me())).rejects.toThrow(/section_ids/);
    expect(updates).toEqual([]);
  });
});

describe("getSignOff", () => {
  it("gives the whole text, its basis and the record, and changes nothing", async () => {
    const r = await getSignOff(db, "SI-0001", me());
    expect(r).toMatchObject({
      ready: true, blockers: [], basis: "b1", piece_text: "# Pilots\n\n## One\n\nFirst text.\n\n## Two\n\nSecond text.",
      record: { sections_started_by_ai: ["One"], sections_written_by_hand: ["Two"], approved_research_items: 1, customer_approval: null, final_scope_check: "t" },
    });
    expect(r.worth_a_look).toEqual(["Scope point only partly covered: Compare (No figures.)"]);
    expect(r.sign_off_means).toMatch(/writer's name/);
    expect(updates).toEqual([]);
    expect(rpcs.map((x) => x.fn).sort()).toEqual(["is_editor", "piece_text_basis"]);
  });

  it("lists everything that blocks it", async () => {
    w.sections[1].status = "writing";
    w.piece = { ...w.piece, final_check: null, recipe: recipe({ customer_approval: true }, { required: true, editor_required: true }) };
    w.locks = [{ holder_client: "tab-9", holder_label: "Priya" }, { holder_client: me(), holder_label: "Claude" }];
    const r = await getSignOff(db, "SI-0001", me());
    expect(r.ready).toBe(false);
    expect(r.blockers).toEqual([
      expect.stringContaining('Not marked as written yet: "Two"'), expect.stringContaining("final scope check has not run"),
      expect.stringContaining("customer's approval is not recorded"), expect.stringContaining("Only an editor"), expect.stringContaining("Priya is editing"),
    ]);
  });

  it("needs an editor when the company keeps an editorial record, and an editor can sign", async () => {
    w.company.editorial_record = true;
    w.piece.recipe = recipe({}, { required: false });
    expect((await getSignOff(db, "SI-0001", me())).blockers).toEqual([expect.stringContaining("Only an editor")]);
    w.editor = true;
    expect(await getSignOff(db, "SI-0001", me())).toMatchObject({ ready: true, sign_off_means: expect.stringMatching(/name goes on the record/) });
  });

  it("says when the text changed after the final check, and does not stop for it", async () => {
    w.basis = "b2";
    const r = await getSignOff(db, "SI-0001", me());
    expect(r.ready).toBe(true);
    expect(r.worth_a_look).toContain("The text changed after the final scope check. Offer to run it again.");
  });

  it("says that a check from Writ itself may be about older text", async () => {
    w.piece.final_check = { checked_at: "2026-12-25T10:00:00Z", results: [] };
    for (const s of w.sections) s.updated_at = "2026-12-25T09:00:00Z";
    expect((await getSignOff(db, "SI-0001", me())).worth_a_look).toEqual([]);
    w.sections[1].updated_at = "2026-12-25T11:00:00.5+00:00";
    expect((await getSignOff(db, "SI-0001", me())).worth_a_look).toEqual([expect.stringMatching(/may be about older text/)]);
  });

  it("stops for a separate final version, which it does not show", async () => {
    w.piece.final_text = "Other words";
    const r = await getSignOff(db, "SI-0001", me());
    expect(r.blockers).toEqual([expect.stringMatching(/separate final version/)]);
    expect(JSON.stringify(r)).not.toContain("Other words");
  });

  it("does not repeat the title over a piece of one section", async () => {
    w.sections = [{ ...w.sections[0], heading: "Pilots" }];
    expect((await getSignOff(db, "SI-0001", me())).piece_text).toBe("# Pilots\n\nFirst text.");
  });

  it("knows a signed-off piece", async () => {
    w.piece = { ...w.piece, stage: "done", signed_off_at: "2026-12-25" };
    expect(await getSignOff(db, "SI-0001", me())).toMatchObject({ ready: false, blockers: [], signed_off_at: "2026-12-25" });
  });
});

describe("signOff", () => {
  it("signs off the text that was read", async () => {
    expect(await signOff(db, "SI-0001", "b1", me())).toMatchObject({ signed_off: true, code: "SI-0001" });
    expect(called("sign_off")).toEqual([{ target_piece: PIECE, expected_basis: "b1" }]);
  });

  it("refuses other text, also when it changes in the last moment", async () => {
    await expect(signOff(db, "SI-0001", "old", me())).rejects.toThrow(/text changed after you read it/);
    expect(called("sign_off")).toEqual([]);
    w.rpcError.sign_off = "the text changed after it was read";
    await expect(signOff(db, "SI-0001", "b1", me())).rejects.toThrow(/Call writ_get_sign_off again/);
  });

  it("refuses with the reasons while something blocks it, and when it is done already", async () => {
    w.sections[0].status = "writing";
    await expect(signOff(db, "SI-0001", "b1", me())).rejects.toThrow(/Not signed off\. Not marked as written yet: "One"/);
    w.piece.stage = "done";
    await expect(signOff(db, "SI-0001", "b1", me())).rejects.toThrow(/already signed off/);
    expect(called("sign_off")).toEqual([]);
  });
});

describe("recordCustomerApproval", () => {
  it("records who approved, when the format asks for it", async () => {
    w.piece.recipe = recipe({ customer_approval: true });
    expect(await recordCustomerApproval(db, "SI-0001", " Priya ", "By email")).toEqual({ recorded: true, code: "SI-0001", approver: "Priya" });
    expect(called("record_customer_approval")).toEqual([{ target_piece: PIECE, approver: "Priya", note: "By email" }]);
    await expect(recordCustomerApproval(db, "SI-0001", " ")).rejects.toThrow(/Name the person/);
    w.piece.stage = "done";
    await expect(recordCustomerApproval(db, "SI-0001", "Priya")).rejects.toThrow(/at done/);
  });

  it("is refused for other formats", async () => {
    await expect(recordCustomerApproval(db, "SI-0001", "Priya")).rejects.toThrow(/does not ask/);
    expect(called("record_customer_approval")).toEqual([]);
  });
});

describe("saveFinalChecks with a basis", () => {
  const contract = { results: [{ expectation: 1, status: "met" as const, evidence: "First" }] };
  it("keeps the basis with the result, and saves nothing for text that changed", async () => {
    await saveFinalChecks(db, "SI-0001", { contract, basis: "b1" });
    expect(updates[0].patch.final_check).toMatchObject({ basis: "b1", results: [{ status: "met" }] });
    await expect(saveFinalChecks(db, "SI-0001", { contract, basis: "old" })).rejects.toThrow(/text changed after you read it for the final checks/);
    expect(updates).toHaveLength(1);
  });
  it("works without one, as before", async () => {
    await saveFinalChecks(db, "SI-0001", { contract });
    expect(updates[0].patch.final_check).not.toHaveProperty("basis");
  });
});
