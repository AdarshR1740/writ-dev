// Check the request body before a function does anything with it.
// A bad body gets a short 400 that names the field, never the value that was sent.

import { z } from "npm:zod@4.6.7";
import { UserError } from "./cors.ts";

export { z };

/** The largest request body any function accepts, in bytes. Source text and drafts are the biggest fields. */
export const MAX_BODY_BYTES = 4_000_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An ID from the database. Same shape check as `requireRole` (Zod's own `uuid()` is stricter about version bits). "" counts as not sent, so the function's own "missing" message still shows. */
export const id = z.union([z.string().regex(UUID), z.literal("")]).nullish();

/** A string with a length cap. `null` and missing both mean "not sent". */
export const str = (max: number) => z.string().max(max).nullish();

export const flag = z.boolean().nullish();

function describe(issue: z.core.$ZodIssue): string {
  switch (issue.code) {
    case "too_big": return "is too long";
    case "invalid_type": return "has the wrong type";
    default: return "is not valid";
  }
}

/** Parse a value against a schema, or throw a 400 UserError that names the first bad field. */
export function parseBody<S extends z.ZodType>(schema: S, raw: unknown): z.infer<S> {
  const result = schema.safeParse(raw);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const field = issue.path.map(String).join(".");
  throw new UserError(field ? `The request field "${field}" ${describe(issue)}.` : "The request body is not valid.", 400, field ? { field } : undefined);
}

/** Read a request's JSON body and check it against a schema. */
export async function readBody<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S>> {
  const tooLarge = () => new UserError("That request is too large.", 413);
  // Refuse on the declared size first, so an oversize body is not read at all.
  if (Number(req.headers.get("content-length")) > MAX_BODY_BYTES) throw tooLarge();
  const raw = await req.text();
  // Content-Length can be missing or wrong, so count the bytes actually read.
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) throw tooLarge();
  let parsed: unknown;
  try {
    parsed = raw.trim() === "" ? {} : JSON.parse(raw);
  } catch {
    throw new UserError("The request body must be JSON.");
  }
  return parseBody(schema, parsed);
}
