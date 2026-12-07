// @vitest-environment jsdom
import { cleanup, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { render } from "../test/render";
import { fakeDb } from "../test/fakeDb";

vi.mock("./AddMaterial", () => ({ AddMaterial: () => null }));
const ctx = vi.hoisted(() => ({ role: "editor" as "editor" | "member" }));
vi.mock("../lib/session", () => ({
  useCompany: () => ({ id: "c1", name: "Acme", role: ctx.role }),
  useSession: () => ({ session: { user: { id: "u1" } } }),
}));

import { DocumentWorkbench } from "./DocumentWorkbench";

function setup() {
  fakeDb((q) => {
    if (q.table === "context_documents") return { data: { id: "d1", company_id: "c1", kind: "icp", content: "Text", version: 1 } };
    if (q.table === "context_inputs") {
      return { data: [{ id: "i1", document_id: "d1", company_id: "c1", origin: "paste", label: "Notes", content: "Hello", merged_at: "2026-03-01T00:00:00Z", created_at: "2026-03-01T00:00:00Z" }] };
    }
    if (q.table === "document_proposals") return { data: [] };
  });
}
const show = () => render(<DocumentWorkbench documentId="d1" companyId="c1" methods={[]} copy={{} as never} />);

beforeEach(() => { ctx.role = "editor"; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("DocumentWorkbench removal", () => {
  it("shows Remove on a source to an editor", async () => {
    setup();
    show();
    expect(await screen.findByRole("button", { name: /^Remove/ })).toBeTruthy();
  });

  it("hides Remove on a source from a member", async () => {
    ctx.role = "member";
    setup();
    show();
    await screen.findByText("paste"); // the source is on screen, so its Remove button would be too
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
  });
});
