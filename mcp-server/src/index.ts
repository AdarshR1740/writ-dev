#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CLIENT_ID } from "./client-id.js";
import { buildServer, errorFields, log } from "./server.js";

async function main() {
  // Hosted: `node dist/index.js --http` (see ../docs/hosting.md). Anything else is the stdio server.
  if (process.argv.includes("--http")) {
    const { startHttp, configFromEnv } = await import("./http.js");
    await startHttp(configFromEnv(process.env));
    return;
  }
  // stdio has no sign-in (the password mode was removed). It only lets tests and the contract and docs scripts list the
  // tools. Every tool call answers with this message; real use goes through the hosted server above.
  const db = async (): Promise<SupabaseClient> => {
    throw new Error("Sign-in over stdio was removed. Use the hosted Writ connector in Claude (see docs/hosting.md).");
  };
  await buildServer({ db, clientId: CLIENT_ID }).connect(new StdioServerTransport());
  log("ready");
}
main().catch((e) => { log("fatal", errorFields(e)); process.exit(1); });
