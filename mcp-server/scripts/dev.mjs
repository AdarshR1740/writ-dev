// Runs the server on this machine for Claude Code, rebuilding and restarting it after each edit: npm run dev
// See README.md, "Run it locally". Settings come from mcp-server/.env.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { connect } from "node:net";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const cwd = fileURLToPath(new URL("..", import.meta.url));
const tsc = fileURLToPath(new URL("../node_modules/typescript/bin/tsc", import.meta.url));
const run = (args) => spawn(process.execPath, args, { cwd, stdio: "inherit" });

if (!existsSync(new URL("../.env", import.meta.url))) {
  console.error('No mcp-server/.env yet. See README.md, "Run it locally".');
  process.exit(1);
}
// If something already answers on the port, the new server would fail quietly and Claude would keep talking to the old one.
const port = Number(parseEnv(readFileSync(new URL("../.env", import.meta.url), "utf8")).PORT || 3100);
const taken = await new Promise((resolve) => {
  const s = connect({ port, host: "127.0.0.1" }, () => { s.destroy(); resolve(true); });
  s.on("error", () => resolve(false));
});
if (taken) {
  console.error(`Port ${port} is already in use. Stop the other server first.`);
  process.exit(1);
}
// Build once first, so the server never starts on old code.
if (spawnSync(process.execPath, [tsc], { cwd, stdio: "inherit" }).status !== 0) process.exit(1);

const children = [run([tsc, "--watch", "--preserveWatchOutput"]), run(["--watch", "--env-file=.env", "dist/index.js", "--http"])];
let stopping = false;
const stop = (code) => {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill();
  process.exitCode = code;
};
for (const c of children) c.on("exit", (code) => stop(code ?? 1));
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => stop(0));
