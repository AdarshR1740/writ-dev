import { beforeEach, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { exportPiece, sendToWordpress } from "./writ.js";

const PIECE = "11111111-1111-4111-8111-111111111111";
const A = { title: "Survey", url: "https://a.example/s", published: "2025" };
let w: { stage: string; sections: Record<string, unknown>[]; items: Record<string, unknown>[]; site: string | null; line: string; meta: Record<string, string> | null; sent: Record<string, unknown>[]; sentError: string | null; recordError: string | null; answer: { data: unknown; error: unknown } };
let rpcs: { fn: string; args: Record<string, unknown> }[];
let invoked: { name: string; body: Record<string, unknown> }[];

const db = {
  rpc: async (fn: string, args: Record<string, unknown>) => { rpcs.push({ fn, args }); return { data: null, error: w.recordError ? { message: w.recordError } : null }; },
  functions: { invoke: async (name: string, o: { body: Record<string, unknown> }) => { invoked.push({ name, body: o.body }); return w.answer; } },
  from(table: string) {
    const data = (): unknown[] => ({
      pieces: [{ id: PIECE, code: "SI-0001", title: "Why pilots stall", stage: w.stage, company_id: "c1", recipe: {}, seo_geo_final: w.meta }],
      companies: [{ disclosure_line: w.line }], research_items: w.items, piece_sections: w.sections,
      publishing_targets: w.site ? [{ site_url: w.site }] : [], piece_events: w.sent,
    } as Record<string, unknown[]>)[table] ?? [];
    const q: Record<string, unknown> = {};
    for (const k of ["select", "eq", "not", "order", "limit", "or", "ilike"]) q[k] = () => q;
    q.maybeSingle = async () => ({ data: data()[0] ?? null, error: null });
    q.then = (resolve: (v: unknown) => void) => resolve(table === "piece_events" && w.sentError ? { data: null, error: { message: w.sentError } } : { data: data(), error: null });
    return q;
  },
} as unknown as SupabaseClient;

beforeEach(() => {
  rpcs = [];
  invoked = [];
  w = {
    stage: "done", site: "https://blog.example.com", line: "Written with AI help.", meta: { meta_title: "Pilots", meta_description: "Why they stall." }, sent: [], sentError: null, recordError: null,
    sections: [{ heading: "The cause", content: "It is **data** & [proof](https://a.example/s).", level: 2 }, { heading: "First step", content: "- One\n- Two", level: 3 }],
    items: [{ sources: A }, { sources: [A] }, { sources: null }, { sources: { title: "Notes", url: null, published: null } }],
    answer: { data: { post_id: 7, edit_url: "https://blog.example.com/wp-admin/post.php?post=7&action=edit" }, error: null },
  };
});

describe("exportPiece", () => {
  it("gives the text as Markdown, says what can be added, and records it", async () => {
    const r = await exportPiece(db, "SI-0001", "markdown");
    expect(r).toMatchObject({
      file_name: "why-pilots-stall.md", meta_title: "Pilots", meta_description: "Why they stall.", can_add_sources: 2, can_add_disclosure: "Written with AI help.",
      wordpress: { site: "https://blog.example.com", sent_before: null },
      text: "# Why pilots stall\n\n## The cause\n\nIt is **data** & [proof](https://a.example/s).\n\n### First step\n\n- One\n- Two\n",
    });
    expect(rpcs).toEqual([{ fn: "record_export", args: { target_piece: PIECE, export_kind: "markdown" } }]);
  });

  it("gives HTML for a CMS, with each source once and the disclosure line when asked", async () => {
    const r = await exportPiece(db, "SI-0001", "html", { sources: true, disclosure: true });
    expect(r.file_name).toBe("why-pilots-stall.html");
    expect(r.text!).toContain("<h2>The cause</h2>\n<p>It is <strong>data</strong> &amp; <a href=\"https://a.example/s\">proof</a>.</p>\n<h3>First step</h3>");
    expect(r.text!.match(/Survey/g)).toHaveLength(1);
    expect(r.text).toMatch(/<li>Notes<\/li>\n<\/ol>\n<p><em>Written with AI help\.<\/em><\/p>$/);
    expect(r).not.toHaveProperty("can_add_sources");
    expect(r).not.toHaveProperty("can_add_disclosure");
  });

  it("says when the piece was sent to WordPress before, and when no site is connected", async () => {
    w.sent = [{ created_at: "2026-12-20", detail: { kind: "wordpress", edit_url: "https://blog.example.com/wp-admin/post.php?post=3" } }];
    expect((await exportPiece(db, "SI-0001", "markdown")).wordpress).toEqual({ site: "https://blog.example.com", sent_before: { at: "2026-12-20", edit_url: "https://blog.example.com/wp-admin/post.php?post=3" } });
    w.sent = [{ created_at: "2026-12-20", detail: { kind: "wordpress", edit_url: "https://bad.example/wp-login" } }];
    expect((await exportPiece(db, "SI-0001", "markdown")).wordpress).toMatchObject({ sent_before: { edit_url: null } });
    w.sent = [{ created_at: "2026-12-20", detail: { kind: "wordpress", edit_url: 1 } }];
    expect((await exportPiece(db, "SI-0001", "markdown")).wordpress).toMatchObject({ sent_before: { edit_url: null } });
    w.sentError = "down";
    expect((await exportPiece(db, "SI-0001", "markdown")).wordpress).toMatchObject({ sent_before: "unknown" });
    w.site = null;
    expect((await exportPiece(db, "SI-0001", "markdown")).wordpress).toBeNull();
  });

  it("gives the details without the text, and does not note that as an export", async () => {
    const r = await exportPiece(db, "SI-0001", "details");
    expect(r).toMatchObject({ format: "details", meta_title: "Pilots", can_add_sources: 2, wordpress: { site: "https://blog.example.com", sent_before: null } });
    expect(r).not.toHaveProperty("text");
    expect(r).not.toHaveProperty("file_name");
    expect(rpcs).toEqual([]);
  });

  it("still gives the text when the history could not be saved, and says so", async () => {
    w.recordError = "down";
    const r = await exportPiece(db, "SI-0001", "markdown");
    expect(r.text).toContain("## The cause");
    expect(r.warning).toMatch(/could not be saved in the piece's history: down/);
  });

  it("refuses a piece that is not signed off", async () => {
    w.stage = "writing";
    await expect(exportPiece(db, "SI-0001", "markdown")).rejects.toThrow(/Only a signed-off piece.*writ_get_sign_off/);
    await expect(sendToWordpress(db, "SI-0001", "https://blog.example.com")).rejects.toThrow(/Only a signed-off piece/);
    expect(rpcs.length + invoked.length).toBe(0);
  });
});

describe("sendToWordpress", () => {
  it("sends a draft to the site that the writer agreed to", async () => {
    const r = await sendToWordpress(db, "SI-0001", "https://blog.example.com/");
    expect(r).toMatchObject({ sent: true, site: "https://blog.example.com", edit_url: expect.stringContaining("post=7") });
    expect(invoked).toEqual([{ name: "publish", body: { action: "wordpress_draft", piece_id: PIECE, site_url: "https://blog.example.com", title: "Pilots", excerpt: "Why they stall.", html: expect.stringMatching(/^<h2>The cause/) } }]);
  });

  it("sends nothing to another site, or with none connected", async () => {
    await expect(sendToWordpress(db, "SI-0001", "https://other.example.com")).rejects.toThrow(/connected site is https:\/\/blog\.example\.com/);
    w.site = null;
    await expect(sendToWordpress(db, "SI-0001", "https://blog.example.com")).rejects.toThrow(/No WordPress site is connected/);
    expect(invoked).toEqual([]);
  });

  it("passes on what went wrong, in plain words", async () => {
    w.answer = { data: null, error: { context: new Response(JSON.stringify({ error: "WordPress rejected the saved credentials." }), { status: 400 }) } };
    await expect(sendToWordpress(db, "SI-0001", "https://blog.example.com")).rejects.toThrow("Not sent to WordPress: WordPress rejected the saved credentials.");
    w.answer = { data: null, error: { context: new Response(JSON.stringify({ error: "WordPress did not answer. The draft may be there already." }), { status: 502 }) } };
    await expect(sendToWordpress(db, "SI-0001", "https://blog.example.com")).rejects.toThrow(/^WordPress did not answer/);
    w.answer = { data: null, error: { context: new Response("oops", { status: 504 }) } };
    await expect(sendToWordpress(db, "SI-0001", "https://blog.example.com")).rejects.toThrow(/may or may not be there/);
    w.answer = { data: null, error: new Error("fetch failed") };
    await expect(sendToWordpress(db, "SI-0001", "https://blog.example.com")).rejects.toThrow(/look in WordPress before you try again/);
    w.answer = { data: { edit_url: "https://x", warnings: [{ message: "The history has a gap." }] }, error: null };
    expect((await sendToWordpress(db, "SI-0001", "https://blog.example.com")).warnings).toEqual(["The history has a gap."]);
  });
});
