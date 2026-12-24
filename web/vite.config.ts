import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // scripts/check.sh gives its test server a folder of its own, so that it can run beside your dev server.
  cacheDir: process.env.VITE_CACHE_DIR || undefined,
  // The privacy notice and terms live at the repo root; the dev server must be allowed to read them.
  server: { fs: { allow: [".."] } },
});
