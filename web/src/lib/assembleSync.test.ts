import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import * as web from "./assemble";
// The edge copy has no imports, so the web test run can load it directly.
import * as edge from "../../../supabase/functions/_shared/assemble";

const edgePath = resolve(__dirname, "../../../supabase/functions/_shared/assemble.ts");
const webPath = resolve(__dirname, "./assemble.ts");

/** The code of the shared part: from the `AssemblyRow` interface to the end of `assemble`, comments removed. */
function sharedCode(path: string): string {
  const text = readFileSync(path, "utf8");
  const start = text.indexOf("export interface AssemblyRow");
  const endMarker = "export function assemble";
  const end = text.indexOf("\n}\n", text.indexOf(endMarker)) + 3;
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return text
    .slice(start, end)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ")
    .trim();
}

describe("assemble: web and edge copies stay in step", () => {
  it("has the same code for AssemblyRow, headingLine and assemble", () => {
    expect(sharedCode(edgePath)).toBe(sharedCode(webPath));
  });

  const rows: web.AssemblyRow[] = [
    { heading: "One", content: "  a \n", level: 2 },
    { heading: "Sub", content: "b", level: 3 },
    { heading: "Old", content: "", level: null },
    { heading: "None", content: "c" },
  ];

  it("gives the same text for the same rows", () => {
    expect(edge.assemble(rows)).toBe(web.assemble(rows));
    expect(edge.assemble(rows, { trim: true })).toBe(web.assemble(rows, { trim: true }));
    expect(edge.assemble([])).toBe(web.assemble([]));
  });

  it("gives the same heading line for every level", () => {
    for (const level of [2, 3, null, undefined]) {
      expect(edge.headingLine({ heading: "H", level })).toBe(web.headingLine({ heading: "H", level }));
    }
  });
});
