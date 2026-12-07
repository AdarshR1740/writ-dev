import assert from "node:assert/strict";
import { buildImageVariants } from "./images.ts";

const three = (["literal", "metaphor", "graphic"] as const).map((kind) => ({ kind, shows: ` ${kind} shows `, prompt: ` ${kind} prompt ` }));
const saved = [
  { kind: "literal", shows: "old", prompt: "old literal", edited: true },
  { kind: "metaphor", shows: "old", prompt: "old metaphor" },
];

Deno.test("image prompts: a full run trims all three and clears the edited mark", () => {
  const out = buildImageVariants(three, null, null);
  assert.deepEqual(out.map((v) => `${v.kind}:${v.shows}:${v.prompt}:${v.edited}`), ["literal:literal shows:literal prompt:false", "metaphor:metaphor shows:metaphor prompt:false", "graphic:graphic shows:graphic prompt:false"]);
});

Deno.test("image prompts: a full run needs all three kinds", () => {
  assert.throws(() => buildImageVariants(three.slice(0, 2), null, null), /all three/);
  assert.throws(() => buildImageVariants([three[0], three[0], three[1]], null, null), /all three/);
});

Deno.test("image prompts: redoing one keeps the others and their edits, and adds the kind if it was missing", () => {
  const redo = buildImageVariants([three[0]], "literal", { variants: saved });
  assert.deepEqual(redo, [
    { kind: "literal", shows: "literal shows", prompt: "literal prompt", edited: false },
    { kind: "metaphor", shows: "old", prompt: "old metaphor", edited: false },
  ]);
  const added = buildImageVariants([three[2]], "graphic", { variants: saved });
  assert.equal(added.length, 3);
  assert.equal(added[0].edited, true);
});

Deno.test("image prompts: redoing one needs a full set saved first, and the kind in the answer", () => {
  assert.throws(() => buildImageVariants([three[0]], "literal", null), /all three image prompts first/);
  assert.throws(() => buildImageVariants([three[1]], "literal", { variants: saved }), /did not return that/);
});
