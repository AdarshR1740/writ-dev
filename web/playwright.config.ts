import { defineConfig } from "@playwright/test";

// Browser tests. They run in CI against a local Supabase (the `e2e` job in .github/workflows/ci.yml). The app's address and
// key come from VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY. The files end in .e2e.ts so that Vitest does not pick them up.
// scripts/check.sh picks another port, so that it can run beside your own dev server.
const port = process.env.E2E_PORT ?? "5173";

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.e2e.ts",
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://127.0.0.1:${port}`, trace: "retain-on-failure" },
  webServer: {
    command: `npx vite --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
