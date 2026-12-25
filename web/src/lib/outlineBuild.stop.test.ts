import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
let answer: unknown = null;

vi.mock("./supabase", async () => {
  const real = await vi.importActual<typeof import("./supabase")>("./supabase");
  return {
    ...real,
    callFunction: vi.fn(async (_name: string, body: { task: string }) => {
      calls.push(body.task);
      if (answer instanceof Error) throw answer;
      return answer;
    }),
  };
});

import { createOutlineFlow, READY_NOTE, type CreateOutlineDeps } from "./outlineBuild";
import type { Draft } from "./outlineRows";
import { StoppedError } from "./supabase";

const row = (over: Partial<Draft> = {}): Draft => ({ key: "a", level: 2, depth: "deep", heading: "Old", purpose: "", expectation_ids: [], structure: [{ type: "answer", note: "plan" }], ...over });
const deps = (over: Partial<CreateOutlineDeps> = {}) => {
  const d = { save: vi.fn(async (_list: Draft[]) => {}), setUndo: vi.fn(), setNote: vi.fn() };
  return { ...d, all: { pieceId: "p1", draft: [], expectations: [], canNest: true, idOf: (k: string) => k, ...d, ...over } as CreateOutlineDeps };
};

describe("createOutlineFlow", () => {
  beforeEach(() => { calls.length = 0; answer = { sections: [{ heading: "A", purpose: "p", expectations: [] }] }; });

  it("saves the sections as a draft and runs nothing else after it", async () => {
    const d = deps();
    await createOutlineFlow(d.all);
    expect(calls).toEqual(["outline_build"]);
    expect(d.save).toHaveBeenCalledTimes(1);
    expect(d.save.mock.calls[0][0]).toMatchObject([{ heading: "A", depth: "standard", structure: [] }]);
    expect(d.setNote).toHaveBeenCalledWith(READY_NOTE);
    // There was no outline to go back to.
    expect(d.setUndo).not.toHaveBeenCalled();
  });

  it("keeps the outline it replaced for Undo, content plans included", async () => {
    const before = [row()];
    const d = deps({ draft: before });
    await createOutlineFlow(d.all);
    expect(d.setUndo).toHaveBeenCalledWith(before);
  });

  it("keeps the headings of a template format", async () => {
    answer = { sections: [{ id: "a", heading: "Old", purpose: "New direction", expectations: [] }] };
    const d = deps({ draft: [row()], canNest: false });
    await createOutlineFlow(d.all);
    expect(d.save.mock.calls[0][0]).toMatchObject([{ key: "a", heading: "Old", purpose: "New direction", structure: [] }]);
  });

  it.each([["stopped", new StoppedError()], ["failed", new Error("boom")]])("changes nothing when it is %s", async (_name, error) => {
    answer = error;
    const d = deps({ draft: [row()] });
    await expect(createOutlineFlow(d.all)).rejects.toBe(error);
    expect(d.save).not.toHaveBeenCalled();
    expect(d.setUndo).not.toHaveBeenCalled();
    expect(d.setNote).not.toHaveBeenCalled();
  });
});
