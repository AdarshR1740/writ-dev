// Run with: deno test --allow-env supabase/functions/_shared/
import assert from "node:assert/strict";
import { aiBody, fetchUrlBody, providerKeysBody, publishBody, researchBody } from "./schemas.ts";
import { parseBody, readBody } from "./validate.ts";
import { UserError } from "./cors.ts";

const ID = "123e4567-e89b-12d3-a456-426614174000";

function bad(fn: () => unknown): UserError {
  try {
    fn();
  } catch (e) {
    assert.ok(e instanceof UserError, "expected a UserError");
    return e;
  }
  throw new Error("expected the body to be refused");
}

Deno.test("ai: accepts a normal body and drops unknown fields", () => {
  const b = parseBody(aiBody, { task: "section_draft", piece_id: ID, section_id: ID, client: "tab-1", extra: "x" });
  assert.equal(b.task, "section_draft");
  assert.equal("extra" in b, false);
});

Deno.test("ai: accepts null for optional fields", () => {
  const b = parseBody(aiBody, { task: "ask", company_id: ID, question: null, retry: null });
  assert.equal(b.question, null);
});

Deno.test("ai: refuses a missing task, a bad ID, a wrong type and an unknown enum value", () => {
  assert.equal(bad(() => parseBody(aiBody, {})).status, 400);
  assert.match(bad(() => parseBody(aiBody, { task: "x", piece_id: "not-an-id" })).message, /piece_id/);
  assert.equal(parseBody(aiBody, { task: "x", piece_id: "" }).piece_id, "");
  assert.match(bad(() => parseBody(aiBody, { task: "x", retry: "yes" })).message, /retry/);
  assert.match(bad(() => parseBody(aiBody, { task: "x", scope: "everything" })).message, /scope/);
  assert.match(bad(() => parseBody(aiBody, { task: "x", edits: "5" })).message, /edits/);
});

Deno.test("ai: refuses text over its cap", () => {
  assert.match(bad(() => parseBody(aiBody, { task: "x", text: "a".repeat(400_001) })).message, /too long/);
});

Deno.test("an error names the field but never echoes the value", () => {
  const e = bad(() => parseBody(aiBody, { task: "x", piece_id: "SECRET-VALUE" }));
  assert.equal(e.message.includes("SECRET-VALUE"), false);
});

Deno.test("refuses a body that is not an object", () => {
  for (const raw of [null, [], "text", 5]) assert.equal(bad(() => parseBody(aiBody, raw)).status, 400);
});

Deno.test("the other functions check their enums and IDs", () => {
  assert.match(bad(() => parseBody(providerKeysBody, { provider: "azure" })).message, /provider/);
  assert.match(bad(() => parseBody(providerKeysBody, { action: "drop" })).message, /action/);
  assert.match(bad(() => parseBody(fetchUrlBody, { company_id: "1" })).message, /company_id/);
  assert.match(bad(() => parseBody(publishBody, { action: "x" })).message, /action/);
  assert.match(bad(() => parseBody(researchBody, { source_id: "nope" })).message, /source_id/);
  assert.equal(parseBody(researchBody, { action: "search", mode: "estimate", piece_id: ID }).mode, "estimate");
});

Deno.test("readBody: refuses bad JSON and oversize bodies, treats an empty body as {}", async () => {
  const post = (body: string) => new Request("http://x", { method: "POST", body });
  assert.match((await readBody(post("{not json"), fetchUrlBody).catch((e) => e)).message, /JSON/);
  const big = await readBody(post("x".repeat(4_000_001)), fetchUrlBody).catch((e) => e);
  assert.equal(big.status, 413);
  // 1,400,000 three-byte characters is under 4,000,000 characters but over 4,000,000 bytes.
  const wide = await readBody(post("€".repeat(1_400_000)), fetchUrlBody).catch((e) => e);
  assert.equal(wide.status, 413);
  const declared = new Request("http://x", { method: "POST", body: "{}", headers: { "content-length": "9000000" } });
  assert.equal((await readBody(declared, fetchUrlBody).catch((e) => e)).status, 413);
  assert.deepEqual(await readBody(post(""), fetchUrlBody), {});
  assert.equal((await readBody(post(JSON.stringify({ url: "https://a.b" })), fetchUrlBody)).url, "https://a.b");
});
