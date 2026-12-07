import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
let stopAt = "";

// Each server call records its task; the one named in `stopAt` throws StoppedError, as callFunction does after Stop.
vi.mock("./supabase", async () => {
  const real = await vi.importActual<typeof import("./supabase")>("./supabase");
  return {
    ...real,
    callFunction: vi.fn(async (_name: string, body: { task: string }) => {
      calls.push(body.task);
      if (body.task === stopAt) throw new real.StoppedError();
      return { sections: [{ heading: "A", purpose: "p", expectations: [] }] };
    }),
  };
});

import { createOutlineFlow, structureStoppedNote, type CreateOutlineDeps } from "./outlineBuild";

const deps = () => ({
  pieceId: "p1", draft: [], expectations: [], canNest: false, seoGeoCheck: false,
  save: vi.fn(async () => {}), progress: vi.fn(), setUndo: vi.fn(), clearUndoTitle: vi.fn(), openSeo: vi.fn(), onChanged: vi.fn(), setNote: vi.fn(),
}) as unknown as CreateOutlineDeps & { save: ReturnType<typeof vi.fn>; setNote: ReturnType<typeof vi.fn>; onChanged: ReturnType<typeof vi.fn> };

describe("createOutlineFlow stop", () => {
  beforeEach(() => { calls.length = 0; stopAt = ""; });

  it("changes nothing when stopped while the sections are being planned", async () => {
    stopAt = "outline_build";
    const d = deps();
    await expect(createOutlineFlow(d)).rejects.toThrow("Stopped.");
    expect(d.save).not.toHaveBeenCalled();
    expect(calls).toEqual(["outline_build"]);
  });

  it("keeps the saved sections and says so when stopped while planning their contents", async () => {
    stopAt = "outline_structure";
    const d = deps();
    await createOutlineFlow(d);
    expect(d.save).toHaveBeenCalledTimes(1);
    expect(d.setNote).toHaveBeenCalledWith(structureStoppedNote);
    expect(calls).toEqual(["outline_build", "outline_structure"]);
  });
});
