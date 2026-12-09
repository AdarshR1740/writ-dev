// Run with: deno test --allow-env supabase/functions/_shared/
import assert from "node:assert/strict";
import { DB_MESSAGE_HIDDEN, errorInfo } from "./log.ts";

Deno.test("errorInfo: a database error keeps its code and drops its message, which can quote user values", () => {
  const info = errorInfo({ code: "22P02", message: 'invalid input syntax for type uuid: "bob@example.com"' });
  assert.deepEqual(info, { name: "Error", code: "22P02", message: DB_MESSAGE_HIDDEN });
  assert.equal(errorInfo({ code: "23505", message: 'duplicate key value violates "x" (email)=(a@b.c)' }).message, DB_MESSAGE_HIDDEN);
  assert.equal(errorInfo({ code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" }).message, DB_MESSAGE_HIDDEN);
});

Deno.test("errorInfo: a database error that is an Error object is treated the same way", () => {
  const err = Object.assign(new Error("value quoted here"), { code: "23505" });
  assert.equal(errorInfo(err).message, DB_MESSAGE_HIDDEN);
});

Deno.test("errorInfo: other errors keep a cut-down message and their name", () => {
  assert.deepEqual(errorInfo(new TypeError("bad thing")), { name: "TypeError", message: "bad thing" });
  assert.equal(errorInfo(new Error("x".repeat(500))).message.length, 200);
  assert.deepEqual(errorInfo("plain text"), { name: "Error", message: "plain text" });
});

Deno.test("errorInfo: a message our own functions raise (P0001) is kept, and a Node-style code is not mistaken for a database one", () => {
  assert.equal(errorInfo({ code: "P0001", message: "Person not found." }).message, "Person not found.");
  assert.equal(errorInfo(Object.assign(new Error("socket closed"), { code: "EPIPE" })).message, "socket closed");
  assert.equal(errorInfo({ code: 12345, message: "exit code" }).message, "exit code");
  // Postgres classes that are not digits-first: a raised exception other than P0001, and foreign-data errors.
  assert.equal(errorInfo({ code: "P0002", message: "no_data_found for x@y.z" }).message, DB_MESSAGE_HIDDEN);
  assert.equal(errorInfo({ code: "HV00N", message: "quoted value" }).message, DB_MESSAGE_HIDDEN);
});
