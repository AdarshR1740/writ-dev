import assert from "node:assert/strict";
import { cleanBeats, isOneSection, structureLines } from "../../_shared/outline.ts";
import { call, jsonResponse, loadHandler, PIECE, post, signIn, stubPublicNet, useFakeDb, USER } from "../../_shared/test-harness.ts";
import { world, type WorldOptions } from "../../_shared/test-world.ts";

const handler = await loadHandler(new URL("../index.ts", import.meta.url).href);

Deno.test("cleanBeats: trims, drops a beat without a name or a line, and keeps 8", () => {
  assert.deepEqual(cleanBeats([{ name: " Hook ", line: " the audit " }, { name: "", line: "x" }, { name: "Proof", line: " " }, {}]), [{ type: "beat", name: "Hook", note: "the audit" }]);
  assert.equal(cleanBeats(Array.from({ length: 12 }, (_, i) => ({ name: `B${i}`, line: "l" }))).length, 8);
});

Deno.test("cleanBeats: a long name or line is shortened to what the database takes", () => {
  const [b] = cleanBeats([{ name: "word ".repeat(20), line: "word ".repeat(100) }]);
  assert.ok(b.name.length <= 60 && b.note.length <= 300);
  assert.match(b.note, /word…$/);
});

Deno.test("structureLines: a beat goes by its name, other blocks by their type", () => {
  assert.equal(structureLines([{ type: "beat", name: "Hook", note: "a" }, { type: "table", note: "b" }]), "- Hook: a\n- table: b");
});

Deno.test("isOneSection: off and beats only", () => {
  assert.deepEqual(["off", "beats", "free", "fixed", undefined].map(isOneSection), [true, true, false, false, false]);
});

const piece = (mode: string, stage: string) => ({ stage, recipe: { outline: { mode } } });
for (const [what, opts, message] of [
  ["a format without beats", { piece: piece("free", "outline") }, /switched off/],
  ["a piece past the Outline step", { piece: piece("beats", "writing") }, /while the outline is open/],
] as [string, WorldOptions, RegExp][]) {
  Deno.test(`beats_suggest is refused for ${what}, before any model call`, async () => {
    signIn(USER);
    const w = await world({ provider: "openai", ...opts });
    useFakeDb(w.answer, w.rpc);
    const net = stubPublicNet(() => jsonResponse({}, 500));
    try {
      const r = await call(handler, post({ task: "beats_suggest", piece_id: PIECE }));
      assert.match(JSON.stringify(r), message);
      assert.equal(net.calls.length, 0);
    } finally {
      net.restore();
    }
  });
}
