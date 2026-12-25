// Copies the app's export rules (web/src/lib/sectionMarkdown.ts and exportText.ts) into src/, so that a piece exported from an AI app
// is the same text as one exported in the web app.
//
//   node scripts/export-text-rules.mjs        (the app repo is the parent folder; or pass its path)
//
// Run it again whenever one of the two files changes in the app, and commit the result. src/export-text-sync.test.ts compares them.

import fs from "node:fs";
import path from "node:path";
import { COPIES, copyOf } from "./text-rules.mjs";

const root = path.join(import.meta.dirname, "..");
const appRoot = process.argv[2] ?? process.env.WRIT_APP_DIR ?? path.join(root, "..");
for (const [from, to] of COPIES) {
  const source = path.join(appRoot, "web", "src", "lib", from);
  if (!fs.existsSync(source)) {
    console.error(`Not found: ${source}. Usage: node scripts/export-text-rules.mjs <path to the Writ app repo>`);
    process.exit(1);
  }
  fs.writeFileSync(path.join(root, "src", to), copyOf(from, fs.readFileSync(source, "utf8")));
  console.log(`src/${to} written`);
}
