// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "../test/render";
import { fakeDb } from "../test/fakeDb";
import type { Piece, Section } from "../lib/types";

// The big editor and the panels have their own tests; here they are plain stand-ins, so this file is about the sign-off page.
vi.mock("./RichEditor", () => ({
  RichEditor: ({ value, label }: { value: string; label: string }) => <div aria-label={label}>{value}</div>,
}));
vi.mock("./MemoryPanel", () => ({ MemoryPanel: () => null }));
vi.mock("./SeoGeoPanel", () => ({ SeoGeoPanel: () => null }));
vi.mock("./WriteLike", () => ({ WriteLike: () => null }));
vi.mock("./ExportPanel", () => ({ ExportPanel: () => <div data-testid="export-panel" /> }));
vi.mock("./WritingStep", () => ({ ContractResults: () => <div data-testid="contract-results" /> }));
vi.mock("./Links", () => ({ MarkdownView: ({ text }: { text: string }) => <div>{text}</div> }));
vi.mock("./LockBanner", () => ({
  LockBanner: ({ holder, what }: { holder: { label: string }; what: string }) => <div role="status">{holder.label} is editing {what}</div>,
}));

const ctx = vi.hoisted(() => ({
  role: "editor" as "editor" | "member",
  lock: { other: null as null | { label: string; kind: "person"; since: string }, problem: null, takeOver: async () => {}, ensure: async () => true },
}));
vi.mock("../lib/session", () => ({
  useCompany: () => ({ id: "c1", name: "Acme", role: ctx.role }),
  useSession: () => ({ session: { user: { id: "u1" } } }),
}));
vi.mock("../lib/locks", () => ({ useEditLock: () => ctx.lock }));
// A "run" button talks to the server, so it is replaced by a plain button.
vi.mock("./ui", async (orig) => {
  const real = await orig<typeof import("./ui")>();
  return { ...real, AiAction: ({ label, disabled, reason }: { label: string; disabled?: boolean; reason?: string }) => (
    <span><button type="button" disabled={disabled}>{label}</button>{disabled && reason ? <small>{reason}</small> : null}</span>
  ) };
});

import { provenance, SignOffStep } from "./SignOffStep";

const section = (over: Partial<Section> = {}): Section => ({
  id: "s1", piece_id: "p1", position: 1, level: 2, depth: "standard", heading: "Why weekly", purpose: "", expectation_ids: [], status: "written",
  brief: null, content: "Weekly planning cut stock-outs.", ai_draft: null, written_by: "writer", contract_check: null, fact_check: null,
  grammar_check: null, prose_check: null, content_rev: 1, structure: null, updated_at: "2026-03-01T00:00:00Z", ...over,
});
// A format with a named sign-off, no final contract check and no customer approval, so each test switches on what it needs.
const recipe = (over: Record<string, unknown> = {}) => ({
  checks: { contract: false, customer_approval: false, seo: false, geo: false },
  signoff: { required: true, editor_required: false, final_paste: false, learn: false },
  contract: { mode: "off" },
  ...over,
});
const piece = (over: Partial<Piece> = {}): Piece => ({
  id: "p1", company_id: "c1", code: "SI-1", version: 1, lineage_id: "l1", revised_by: null, review_due_at: null, last_reviewed_at: null, origin_notes: "",
  title: "Weekly planning", topic: "", primary_keyword: "", format_id: null, goal: "", audience_notes: "", section_timing: "just_in_time", stage: "writing",
  analysis: null, recipe: recipe(), brief_extra: {}, customer_approval: null, outline_confirmed_at: null, final_check: null, final_text: null,
  seo_geo_outline: null, seo_geo_final: null, memory_check: null, signed_off_by: null, signed_off_at: null, created_at: "2026-03-01T00:00:00Z", updated_at: "2026-03-01T00:00:00Z", ...over,
});

interface Setup { sections?: Section[]; company?: Record<string, unknown>; rpc?: (n: string, a: unknown) => { error?: { message: string } } | undefined; loadError?: string }
function setup(s: Setup = {}) {
  const sections = s.sections ?? [section()];
  return fakeDb((q) => {
    if (s.loadError) return { error: { message: s.loadError } };
    if (q.table === "piece_sections") return { data: sections };
    if (q.table === "research_items") return { data: [] };
    if (q.table === "companies") return { data: { editorial_record: false, disclosure_line: "Made with AI help.", ...s.company } };
    if (q.table === "profiles") return { data: { display_name: "Priya", email: "priya@example.com" } };
  }, s.rpc);
}
const show = (p: Piece, onChanged = vi.fn()) => { render(<SignOffStep piece={p} onChanged={onChanged} />); return onChanged; };
const signOffButton = () => screen.getByRole("button", { name: /^(Sign off as|Mark done)/ });

beforeEach(() => {
  ctx.role = "editor";
  ctx.lock.other = null;
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("provenance", () => {
  const rec = (over: Record<string, unknown> = {}) => ({
    sections: [section()], items: [] as { id: string; source_id: string | null; source_type: string; scope: string; reviewed_by: string | null }[],
    company: { editorial_record: false, disclosure_line: "" }, signer: null, ...over,
  });
  const normal = { signoff: { required: true } } as never;

  it("says a piece with no sources was written without separate research", () => {
    expect(provenance(rec(), null, normal)).toBe("Written without separate research. 1 of 1 section written by hand.");
  });
  it("counts sources and says every item was approved by a person", () => {
    const items = [
      { id: "i1", source_id: "a", source_type: "web", scope: "piece", reviewed_by: "u1" },
      { id: "i2", source_id: "a", source_type: "web", scope: "piece", reviewed_by: "u1" },
      { id: "i3", source_id: "b", source_type: "web", scope: "piece", reviewed_by: "u1" },
    ];
    expect(provenance(rec({ items }), null, normal)).toContain("Researched with AI from 2 reviewed sources, every one approved by a person.");
  });
  it("says research was not reviewed when nothing was approved by a person, and counts partly approved items", () => {
    const auto = [{ id: "i1", source_id: "a", source_type: "web", scope: "piece", reviewed_by: null }];
    expect(provenance(rec({ items: auto }), null, normal)).toContain("research was not individually reviewed");
    const mixed = [...auto, { id: "i2", source_id: "b", source_type: "web", scope: "piece", reviewed_by: "u1" }];
    expect(provenance(rec({ items: mixed }), null, normal)).toContain("1 of 2 items were approved by a person");
  });
  it("names AI-started sections and sections not written yet", () => {
    const r = rec({ sections: [section({ written_by: "writer" }), section({ id: "s2", written_by: "ai_then_writer" }), section({ id: "s3", written_by: null })] });
    expect(provenance(r, null, normal)).toContain("1 of 3 sections written by hand; 1 started from an AI draft and edited; 1 not written yet.");
  });
  it("names the approver, or says there was no named sign-off", () => {
    expect(provenance(rec(), "Priya", normal)).toContain("Approved by Priya.");
    expect(provenance(rec(), "Priya", { signoff: { required: false } } as never)).toContain("Marked done by Priya, without a named sign-off.");
    expect(provenance(rec({ company: { editorial_record: true, disclosure_line: "" } }), "Priya", { signoff: { required: false } } as never)).toContain("Approved by Priya.");
  });
  it("says image prompts were written by AI, and edited when they were", () => {
    const ip = (edited: boolean) => ({ variants: [{ edited }] }) as never;
    expect(provenance(rec(), null, normal, ip(false))).toContain("Image prompts: written by AI.");
    expect(provenance(rec(), null, normal, ip(true))).toContain("Image prompts: written by AI and edited by the writer.");
  });
});

describe("SignOffStep", () => {
  it("shows a loading note, then the piece and its sections", async () => {
    setup();
    show(piece());
    expect(screen.getByText("Loading…")).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Weekly planning" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Why weekly" })).toBeTruthy();
    expect(screen.getByLabelText("Text of Why weekly").textContent).toBe("Weekly planning cut stock-outs.");
  });

  it("shows the error when the page cannot load", async () => {
    setup({ loadError: "row-level security" });
    show(piece());
    expect((await screen.findByRole("alert")).textContent).toMatch(/permission/i);
  });

  it("lets a finished piece be signed off, and says who is approving", async () => {
    setup();
    show(piece());
    const button = await screen.findByRole("button", { name: "Sign off as editor" });
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  it("calls the sign_off function and tells the page when it works", async () => {
    const db = setup();
    const onChanged = show(piece());
    fireEvent.click(await screen.findByRole("button", { name: "Sign off as editor" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(db.rpcs).toEqual([{ name: "sign_off", args: { target_piece: "p1", final_version: null } }]);
  });

  it("shows the database's refusal and does not tell the page it worked", async () => {
    setup({ rpc: () => ({ error: { message: "only an editor can sign off" } }) });
    const onChanged = show(piece());
    fireEvent.click(await screen.findByRole("button", { name: "Sign off as editor" }));
    expect((await screen.findByRole("alert")).textContent).toBe("only an editor can sign off");
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("does not sign off while a section is not written, and says why", async () => {
    setup({ sections: [section(), section({ id: "s2", heading: "Second part", status: "writing" })] });
    show(piece());
    await screen.findByRole("button", { name: "Sign off as editor" });
    expect((signOffButton() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByText(/Write every section first/).length).toBeGreaterThan(0);
    // The notice names the section that is still to write.
    expect(screen.getAllByText(/Second part/).length).toBeGreaterThan(1);
  });

  it("needs the final check when the format has one", async () => {
    setup();
    show(piece({ recipe: recipe({ checks: { contract: true, customer_approval: false, seo: false, geo: false }, contract: { mode: "full" } }) }));
    await screen.findByRole("button", { name: "Run final check" });
    expect((signOffButton() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Run the final check first")).toBeTruthy();
  });

  it("allows sign-off once the final check has run", async () => {
    setup();
    show(piece({
      recipe: recipe({ checks: { contract: true, customer_approval: false, seo: false, geo: false }, contract: { mode: "full" } }),
      final_check: { checked_at: "2026-03-02T00:00:00Z", results: [] },
    }));
    await screen.findByRole("button", { name: "Check again" });
    expect((signOffButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it("needs the customer's approval first when the format asks for it", async () => {
    setup();
    show(piece({ recipe: recipe({ checks: { contract: false, customer_approval: true, seo: false, geo: false } }), brief_extra: { customer: "Globex" } }));
    expect(await screen.findByText(/Customer approval \(Globex\)/)).toBeTruthy();
    expect((signOffButton() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Record the customer's approval first")).toBeTruthy();
  });

  it("stops a member from signing off when only an editor may", async () => {
    ctx.role = "member";
    setup({ company: { editorial_record: true } });
    show(piece());
    await screen.findByText("Only an editor can sign off.");
    expect((signOffButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it("stops sign-off while someone else holds the final checks lock, and shows who", async () => {
    ctx.lock.other = { label: "Sam", kind: "person", since: "2026-03-05T10:00:00Z" };
    setup();
    show(piece());
    // The same stand-in lock answers for each section's editor too, so the banner can show more than once.
    const banners = (await screen.findAllByRole("status")).map((b) => b.textContent);
    expect(banners).toContain("Sam is editing the final checks and sign-off");
    expect((signOffButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it("does not sign off when the lock cannot be taken", async () => {
    ctx.lock.ensure = async () => false;
    const db = setup();
    show(piece());
    fireEvent.click(await screen.findByRole("button", { name: "Sign off as editor" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Someone else is working on the final checks/);
    expect(db.rpcs).toEqual([]);
    ctx.lock.ensure = async () => true;
  });

  it("uses 'Mark done' when the format needs no named sign-off", async () => {
    setup();
    show(piece({ recipe: recipe({ signoff: { required: false, editor_required: false, final_paste: false, learn: false } }) }));
    expect(await screen.findByRole("button", { name: "Mark done" })).toBeTruthy();
  });

  it("sends the pasted final version with the sign-off", async () => {
    const db = setup();
    show(piece({ recipe: recipe({ signoff: { required: true, editor_required: false, final_paste: true, learn: false } }) }));
    fireEvent.change(await screen.findByPlaceholderText(/Edited it elsewhere/), { target: { value: "  The published text  " } });
    fireEvent.click(screen.getByRole("button", { name: "Sign off as editor" }));
    await waitFor(() => expect(db.rpcs.length).toBe(1));
    expect(db.rpcs[0].args).toEqual({ target_piece: "p1", final_version: "The published text" });
  });

  it("shows a signed-off piece as read-only, with who signed it and the export panel", async () => {
    setup();
    show(piece({ stage: "done", signed_off_by: "u2", signed_off_at: "2026-03-05T12:00:00Z" }));
    expect(await screen.findByRole("heading", { name: "Signed off" })).toBeTruthy();
    expect(screen.getByText("Priya")).toBeTruthy();
    expect(screen.getByTestId("export-panel")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Sign off as/ })).toBeNull();
    // The text is shown as formatted text, not in an editor.
    expect(screen.queryByLabelText("Text of Why weekly")).toBeNull();
    expect(screen.getByText("Weekly planning cut stock-outs.")).toBeTruthy();
  });

  it("shows the summary of how the piece was made, built from the records", async () => {
    setup();
    show(piece());
    expect(await screen.findByText(/Written without separate research\. 1 of 1 section written by hand\./)).toBeTruthy();
  });
});
