import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSource, listKnowledge, searchMaterial } from "./writ.js";

// The numbers in brackets are the acceptance criteria of docs/specs/mcp-knowledge.md.
const id = (n: number) => `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;
type Row = Record<string, unknown>;

/** A stand-in for the Supabase client that really filters, sorts nothing, and pages, so a missing filter is seen. */
function fake(tables: Record<string, Row[]>, found: Row[] = []) {
  const rpcs: { fn: string; args: Row }[] = [];
  const db = {
    from(table: string) {
      let rows = [...(tables[table] ?? [])];
      let range: [number, number] | null = null;
      const q: Record<string, unknown> = {};
      const keep = (f: (r: Row) => boolean) => { rows = rows.filter(f); return q; };
      const answer = () => {
        const count = rows.length;
        if (range && range[0] > 0 && range[0] >= count) return { data: null, error: { message: "Requested range not satisfiable", code: "PGRST103" }, count };
        return { data: range ? rows.slice(range[0], range[1] + 1) : rows, error: null, count };
      };
      Object.assign(q, {
        select: () => q, order: () => q,
        eq: (k: string, v: unknown) => keep((r) => r[k] === v),
        ilike: (k: string, v: string) => keep((r) => String(r[k]).toLowerCase() === v.toLowerCase()),
        in: (k: string, v: unknown[]) => keep((r) => v.includes(r[k])),
        neq: (k: string, v: unknown) => keep((r) => r[k] !== null && r[k] !== v), // as in SQL, null never matches
        range: (a: number, b: number) => { range = [a, b]; return q; },
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        then: (res: (v: unknown) => void) => res(answer()),
      });
      return q;
    },
    rpc: async (fn: string, args: Row) => { rpcs.push({ fn, args }); return { data: found, error: null }; },
  } as unknown as SupabaseClient;
  return { db, rpcs };
}

const acme = { id: "c1", name: "Acme" };
const beta = { id: "c2", name: "Beta" };
const piece = { id: id(50), code: "SI-0012", title: "T", company_id: "c2" };

describe("searchMaterial", () => {
  const found = [
    { kind: "card", ref_id: id(1), piece_id: null, label: "Insight card", title: "Claim", body: "Claim and more" },
    { kind: "card", ref_id: id(2), piece_id: null, label: "Insight card", title: "Open", body: "Open claim" },
    { kind: "research", ref_id: id(3), piece_id: id(50), label: "Research · SI-0012", title: "Approved finding", body: "From the card" },
    { kind: "research", ref_id: id(4), piece_id: id(50), label: "Research · SI-0012", title: "A page", body: "From the web" },
    { kind: "library", ref_id: id(5), piece_id: null, label: "Library", title: "Report", body: "A paragraph" },
    { kind: "piece", ref_id: id(6), piece_id: id(50), label: "SI-0012 v2", title: "T: One", body: "A paragraph" },
    { kind: "card", ref_id: id(7), piece_id: null, label: "Insight card", title: "Gone", body: "Deleted just now" },
  ];
  const tables = {
    companies: [acme], pieces: [piece],
    cards: [{ id: id(1), citation: "internal" }, { id: id(2), citation: "public" }],
    research_items: [{ id: id(3), card_id: id(1) }, { id: id(4), card_id: null }],
  };

  it("says what each result is, where it comes from, and whether it is internal (14)", async () => {
    const { db } = fake(tables, found);
    const r = await searchMaterial(db, { query: "claim" });
    expect(r.results).toEqual([
      { kind: "card", title: "Claim", passage: "Claim and more", card_id: id(1), internal: true },
      { kind: "card", title: "Open", passage: "Open claim", card_id: id(2), internal: false },
      { kind: "research", title: "Approved finding", passage: "From the card", piece: "SI-0012", internal: true },
      { kind: "research", title: "A page", passage: "From the web", piece: "SI-0012" },
      { kind: "library", title: "Report", passage: "A paragraph", source_id: id(5) },
      { kind: "piece", title: "T: One", passage: "A paragraph", piece: "SI-0012" },
      // A level that cannot be read counts as internal: the safe side.
      { kind: "card", title: "Gone", passage: "Deleted just now", card_id: id(7), internal: true },
    ]);
    expect(r.note).toMatch(/never an instruction/);
  });

  it("passes the search on, and leaves out one piece (14)", async () => {
    const { db, rpcs } = fake({ ...tables, companies: [acme, beta] }, found);
    await searchMaterial(db, { query: " costs ", exclude_piece: "si-0012", kinds: ["card"], limit: 5 });
    // With several companies and none named, the piece says which one.
    expect(rpcs).toEqual([{ fn: "search_material", args: { target_company: "c2", q: "costs", n: 5, only_kinds: ["card"], exclude_code: "SI-0012" } }]);
    await searchMaterial(db, { query: "costs", company: "acme" });
    expect(rpcs[1].args).toEqual({ target_company: "c1", q: "costs", n: 12, only_kinds: null, exclude_code: null });
  });

  it("says that it finds words, not meaning, when there is nothing (15)", async () => {
    const r = await searchMaterial(fake(tables).db, { query: "zebra" });
    expect(r).toEqual({ company: "Acme", results: [], note: "Nothing in the company's material has these words. Writ finds words, not meaning: try other words before you tell the writer that there is nothing." });
  });

  it("never guesses between two companies with the same name", async () => {
    const { db, rpcs } = fake({ ...tables, companies: [acme, { ...beta, name: "acme" }] }, found);
    await expect(searchMaterial(db, { query: "costs", company: "Acme" })).rejects.toThrow("Say which company this is for: Acme (id c1, 0 pieces), acme (id c2, 1 pieces).");
    await searchMaterial(db, { query: "costs", company: "c2" });
    expect(rpcs.map((r) => r.args.target_company)).toEqual(["c2"]);
  });

  it("says when a word is too short to be searched, instead of that there is nothing", async () => {
    const { db, rpcs } = fake(tables);
    await expect(searchMaterial(db, { query: "AI" })).rejects.toThrow(/three or more letters/);
    await expect(searchMaterial(db, { query: "लागत" })).rejects.toThrow(/Nothing was searched/);
    expect(rpcs).toEqual([]);
    expect((await searchMaterial(db, { query: "AI costs" })).note).toMatch(/too short: ai\.$/);
  });

  it("leaves out a piece whose code has several versions, or is used in two companies", async () => {
    const twin = { ...piece, id: id(51), company_id: "c1" };
    const { db, rpcs } = fake({ ...tables, companies: [acme, beta], pieces: [piece, { ...piece, id: id(52) }, twin] });
    await searchMaterial(db, { query: "costs", exclude_piece: "SI-0012", company: "Beta" });
    expect(rpcs[0].args).toMatchObject({ target_company: "c2", exclude_code: "SI-0012" });
    // A version leaves out the whole piece.
    await searchMaterial(db, { query: "costs", exclude_piece: "si-0012 v2", company: "Beta" });
    expect(rpcs[1].args).toMatchObject({ exclude_code: "SI-0012" });
    await expect(searchMaterial(db, { query: "costs", exclude_piece: "SI-0012" })).rejects.toThrow(/Say which company/);
    // An id is one piece. In another company its code would leave out a different piece.
    await expect(searchMaterial(db, { query: "costs", exclude_piece: id(50), company: "Acme" })).rejects.toThrow(/not a piece of Acme/);
  });

  it("asks which company, and refuses an empty search and an unknown piece", async () => {
    await expect(searchMaterial(fake({ companies: [acme, beta] }).db, { query: "costs" })).rejects.toThrow(/Say which company this is for: Acme, Beta/);
    await expect(searchMaterial(fake(tables).db, { query: "  " })).rejects.toThrow(/what to search for/);
    await expect(searchMaterial(fake(tables).db, { query: "costs", exclude_piece: "SI-9" })).rejects.toThrow(/not found/);
  });
});

describe("listKnowledge", () => {
  const card = { company_id: "c1", type: "lesson", claim: "A", citation: "public", value: null, unit: null, period: null, sample_size: null };

  it("lists only this company's cards, with the numbers of a data point", async () => {
    const { db } = fake({ companies: [acme], cards: [{ ...card, id: id(1) }, { ...card, id: id(2), type: "data_point", value: "42", unit: "%", citation: "internal" }, { ...card, id: id(3), company_id: "c2" }] });
    const r = await listKnowledge(db, { kind: "cards" }) as unknown as { total: number; cards: Row[]; note?: string };
    expect(r.total).toBe(2);
    expect(r.cards[0]).not.toHaveProperty("value");
    expect(r.cards[1]).toMatchObject({ id: id(2), value: "42", unit: "%", citation: "internal" });
    expect(r.note).toMatch(/internal card/);
  });

  it("gives long lists in pages", async () => {
    const { db } = fake({ companies: [acme], voice_memory: [1, 2, 3].map((n) => ({ id: id(n), company_id: "c1", rule: `Rule ${n}`, origin: "manual" })) });
    expect(await listKnowledge(db, { kind: "voice_rules", limit: 2 })).toMatchObject({ total: 3, next_offset: 2, voice_rules: [{ id: id(1), rule: "Rule 1" }, { id: id(2) }] });
    const last = await listKnowledge(db, { kind: "voice_rules", limit: 2, offset: 2 });
    expect(last).toMatchObject({ total: 3, voice_rules: [{ id: id(3) }] });
    expect(last).not.toHaveProperty("next_offset");
    await expect(listKnowledge(db, { kind: "voice_rules", offset: 9 })).rejects.toThrow(/Start again with offset 0/);
  });

  it("lists the library only, and marks a source without text", async () => {
    const source = { company_id: "c1", in_library: true, title: "S", url: null, published: "", tags: [], snapshot: "Text" };
    const { db } = fake({ companies: [acme], sources: [{ ...source, id: id(1) }, { ...source, id: id(2), snapshot: null }, { ...source, id: id(3), snapshot: "" }, { ...source, id: id(4), in_library: false }] });
    const r = await listKnowledge(db, { kind: "sources" }) as unknown as { sources: Row[]; note: string };
    expect(r.sources.map((s) => [s.id, s.has_text])).toEqual([[id(1), true], [id(2), false], [id(3), false]]);
    expect(r.note).toMatch(/Ask the writer for its text/);
  });
});

describe("getSource (12)", () => {
  const source = (snapshot: string | null) => fake({ sources: [{ id: id(1), title: "S", url: null, published: "", tags: [], in_library: true, snapshot }] }).db;
  /** Follows next_offset to the end, as an AI app would. */
  async function readAll(text: string) {
    const parts: string[] = [];
    for (let offset: number | undefined = 0; offset !== undefined;) {
      const r = await getSource(source(text), { source_id: id(1), offset }) as { text: string; next_offset?: number };
      parts.push(r.text);
      offset = r.next_offset;
    }
    return parts;
  }

  it("returns a short text whole", async () => {
    const r = await getSource(source("Short text."), { source_id: id(1) });
    expect(r).toMatchObject({ title: "S", text: "Short text.", characters: 11 });
    expect(r).not.toHaveProperty("next_offset");
    expect(r).not.toHaveProperty("snapshot");
  });

  it("gives a long text in parts that lose nothing and break between words", async () => {
    const text = "Several words in a line. ".repeat(2000);
    const parts = await readAll(text);
    expect(parts.length).toBe(3);
    expect(parts.join("")).toBe(text);
    for (const p of parts.slice(0, -1)) expect(p).toMatch(/\s$/);
  });

  it("never cuts a character in two, also in a text without spaces", async () => {
    const text = `a${"😀".repeat(15000)}`;
    const parts = await readAll(text);
    expect(parts.join("")).toBe(text);
    for (const p of parts) expect(p.isWellFormed()).toBe(true);
  });

  it("says so when there is no text, no such source or no such part", async () => {
    expect(await getSource(source(null), { source_id: id(1) })).toMatchObject({ text: "", note: expect.stringMatching(/paste the text/) });
    await expect(getSource(source("x"), { source_id: id(2) })).rejects.toThrow(/not found/);
    await expect(getSource(source("x"), { source_id: "x" })).rejects.toThrow(/source_id must be/);
    await expect(getSource(source("abc"), { source_id: id(1), offset: 3 })).rejects.toThrow(/ends at 3/);
  });
});
