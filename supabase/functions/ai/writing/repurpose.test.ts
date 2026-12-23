import assert from "node:assert/strict";
import { call, COMPANY, loadHandler, PIECE, post, signIn, stubPublicNet, useFakeDb, USER } from "../../_shared/test-harness.ts";
import { openaiReply, world } from "../../_shared/test-world.ts";

const handler = await loadHandler(new URL("../index.ts", import.meta.url).href);
const PLAN = "00000000-0000-4000-8000-0000000000a1";

/** Runs a plan for a format with this outline mode, where the model returns one section, and gives back the saved entries. */
async function savedEntries(mode: string) {
  signIn(USER);
  const w = await world({
    provider: "openai",
    tables: {
      repurpose_plans: { id: PLAN, company_id: COMPANY, status: "draft", shape: "adapt", target_format_id: "f1", source_piece_ids: [PIECE], instructions: "" },
      formats: { name: "LinkedIn post", description: "", recipe: { outline: { mode, template: ["Hook"] } } },
    },
  });
  useFakeDb(w.answer, w.rpc);
  const proposal = { entries: [{ heading: "Plan weekly", angle: "a", notes: "n", items: [], sections: [{ heading: "One", purpose: "p" }] }], not_translated: [], gaps: [] };
  const net = stubPublicNet(() => openaiReply(JSON.stringify(proposal)));
  try {
    const r = await call(handler, post({ task: "repurpose_plan", plan_id: PLAN }));
    const saved = w.wrote("repurpose_plans", "update")[0]?.row as { proposal: { entries: { heading: string; sections: unknown[] }[] } } | undefined;
    assert.ok(saved, `nothing was saved: ${JSON.stringify(r)}`);
    return saved.proposal.entries;
  } finally {
    net.restore();
  }
}

Deno.test("repurpose_plan: a format planned in beats gets no sections, whatever the model returned", async () => {
  const entries = await savedEntries("beats");
  assert.equal(entries[0].heading, "Plan weekly");
  assert.deepEqual(entries[0].sections, []);
});

Deno.test("repurpose_plan: a format with an outline keeps its sections", async () => {
  assert.deepEqual((await savedEntries("free"))[0].sections, [{ heading: "One", purpose: "p" }]);
});
