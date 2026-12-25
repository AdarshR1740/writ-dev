import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { exportPiece, findPiece, getPiece, listPieces } from "./writ.js";

// The numbers in brackets are the acceptance criteria of docs/specs/mcp-finished-pieces.md.
type Row = Record<string, unknown>;
const id = (n: number) => `33333333-3333-4333-8333-${String(n).padStart(12, "0")}`;
const piece = (n: number, more: Row = {}) => ({ id: id(n), code: "SI-0012", version: 1, title: `Piece ${n}`, topic: "", primary_keyword: "", goal: "", audience_notes: "", stage: "done", company_id: "c1", format_id: null, outline_confirmed_at: "x", recipe: {}, updated_at: "2026-01-01", review_due_at: null, last_reviewed_at: null, companies: { name: "Acme" }, ...more });

/** A small database in memory that filters as the real one does. */
function fake(tables: Record<string, Row[]>) {
  return {
    from(table: string) {
      let rows = [...(tables[table] ?? [])];
      const q: Record<string, unknown> = {};
      const keep = (f: (r: Row) => boolean) => { rows = rows.filter(f); return q; };
      Object.assign(q, {
        select: () => q, limit: (n: number) => { rows = rows.slice(0, n); return q; },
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
