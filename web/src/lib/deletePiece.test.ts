import { describe, expect, it } from "vitest";
import { deletePiece, deletePieceById, otherHolders, versionNote, type PieceTable } from "./deletePiece";

describe("deletePiece", () => {
  it("succeeds when one row was removed", async () => {
    await expect(deletePiece(async () => ({ data: [{ id: "p1" }], error: null }))).resolves.toBeUndefined();
  });

  it("fails when no row was removed (row security hides it without an error)", async () => {
    await expect(deletePiece(async () => ({ data: [], error: null }))).rejects.toThrow(/not deleted/);
    await expect(deletePiece(async () => ({ data: null, error: null }))).rejects.toThrow(/not deleted/);
  });

  it("passes on the database error", async () => {
    await expect(deletePiece(async () => ({ data: null, error: { message: "boom" } }))).rejects.toThrow("boom");
  });
});

describe("otherHolders", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  const row = (client: string, label: string, expires: string) => ({ holder_client: client, holder_label: label, expires_at: expires });
  it("lists live locks held by others, once each", () => {
    const rows = [row("a", "Sam", "2026-12-06T12:03:00Z"), row("a", "Sam", "2026-12-06T12:02:00Z"), row("me", "Me", "2026-12-06T12:03:00Z")];
    expect(otherHolders(rows, "me", now)).toEqual(["Sam"]);
  });
  it("ignores expired locks", () => {
    expect(otherHolders([row("a", "Sam", "2026-12-06T11:59:00Z")], "me", now)).toEqual([]);
  });
});

describe("versionNote", () => {
  it("says nothing for a first version nobody revised", () => expect(versionNote(1, null)).toBeNull());
  it("warns when a newer version exists", () => expect(versionNote(1, "x")).toMatch(/newer version/));
  it("says the earlier version comes back for a revision", () => expect(versionNote(2, null)).toMatch(/earlier version/));
});

describe("deletePieceById", () => {
  it("deletes from pieces, matched by id only, and asks for the removed row back", async () => {
    const calls: unknown[][] = [];
    const client: PieceTable = {
      from: (t) => { calls.push(["from", t]); return { delete: () => { calls.push(["delete"]); return { eq: (c, v) => { calls.push(["eq", c, v]); return { select: (cols) => { calls.push(["select", cols]); return Promise.resolve({ data: [{ id: v }], error: null }); } }; } }; } }; },
    };
    await deletePieceById(client, "p1");
    expect(calls).toEqual([["from", "pieces"], ["delete"], ["eq", "id", "p1"], ["select", "id"]]);
  });
});
