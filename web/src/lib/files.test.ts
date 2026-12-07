import { describe, expect, it } from "vitest";
import { ACCEPTED_FILES, readFileText } from "./files";

const file = (content: string, name: string) => new File([content], name);

describe("readFileText", () => {
  it("lists the accepted extensions", () => {
    for (const ext of [".txt", ".md", ".markdown", ".csv", ".json", ".docx", ".pdf"]) expect(ACCEPTED_FILES).toContain(ext);
  });
  it.each(["a.txt", "a.md", "a.markdown", "a.csv", "a.json"])("reads %s as trimmed text", async (name) => {
    expect(await readFileText(file("  hello \n", name))).toBe("hello");
  });
  it("ignores the case of the extension", async () => {
    expect(await readFileText(file("x", "NOTES.TXT"))).toBe("x");
  });
  it("refuses a type it does not support and names the file", async () => {
    await expect(readFileText(file("x", "pic.png"))).rejects.toThrow("pic.png isn't a supported file");
  });
  it("refuses a name that only contains a supported extension in the middle", async () => {
    await expect(readFileText(file("x", "a.txt.exe"))).rejects.toThrow(/supported/);
  });
  it("refuses a file over 15 MB before reading it", async () => {
    const big = new File([], "big.txt");
    Object.defineProperty(big, "size", { value: 15 * 1024 * 1024 + 1 });
    await expect(readFileText(big)).rejects.toThrow("big.txt is larger than 15 MB.");
  });
});
