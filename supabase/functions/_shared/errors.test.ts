// Run with: deno test --allow-env supabase/functions/_shared/
import assert from "node:assert/strict";
import { codeForStatus, errorBody, unexpectedFaultMessage, UserError } from "./errors.ts";

Deno.test("codeForStatus: each status the functions use has its own word", () => {
  const seen: Record<number, string> = { 400: "invalid_input", 401: "unauthorized", 403: "forbidden", 404: "not_found", 405: "method_not_allowed", 409: "conflict", 413: "too_large", 422: "model_failed", 429: "rate_limited", 500: "server_error", 502: "upstream_failed" };
  for (const [status, code] of Object.entries(seen)) assert.equal(codeForStatus(Number(status)), code);
});

Deno.test("codeForStatus: an unlisted status falls back by its class", () => {
  assert.equal(codeForStatus(418), "invalid_input");
  assert.equal(codeForStatus(503), "server_error");
});

Deno.test("errorBody: a plain error gets the code its status gives", () => {
  assert.deepEqual(errorBody(new UserError("Nope.")), { error: "Nope.", code: "invalid_input" });
  assert.deepEqual(errorBody(new UserError("Not yours.", 403)), { error: "Not yours.", code: "forbidden" });
});

Deno.test("errorBody: a code in extra wins, and the other extras are kept", () => {
  const body = errorBody(new UserError("Taken over.", 409, { code: "edit_locked", unsaved: { text: "x" } }));
  assert.deepEqual(body, { error: "Taken over.", code: "edit_locked", unsaved: { text: "x" } });
});

Deno.test("errorBody: a field is sent beside the message", () => {
  assert.deepEqual(errorBody(new UserError("Bad.", 400, { field: "task" })), { error: "Bad.", code: "invalid_input", field: "task" });
});

Deno.test("errorBody: a code that is not text is ignored", () => {
  assert.equal(errorBody(new UserError("Bad.", 404, { code: 7 })).code, "not_found");
});

Deno.test("unexpectedFaultMessage: says what to do and quotes the reference, with no cause", () => {
  const text = unexpectedFaultMessage("ab12cd34");
  assert.match(text, /run it again/);
  assert.match(text, /ab12cd34/);
  assert.doesNotMatch(text, /Something went wrong/);
});
