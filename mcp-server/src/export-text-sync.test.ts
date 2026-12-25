import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error a plain script without types
import { COPIES, copyOf } from "../scripts/text-rules.mjs";

/** The export rules are generated from the app's files. If the app is next to this folder, the copies must still match. */
const lib = `${process.env.WRIT_APP_DIR ?? ".."}/web/src/lib`;

describe("the generated export rules", () => {
  it.skipIf(!existsSync(lib)).each(COPIES as [string, string][])("%s matches its copy (run scripts/export-text-rules.mjs if this fails)", (from, to) => {
    expect(readFileSync(`src/${to}`, "utf8").replace(/\r\n/g, "\n")).toBe(copyOf(from, readFileSync(`${lib}/${from}`, "utf8")));
  });
});
