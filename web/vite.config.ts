import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // The privacy notice and terms live at the repo root; the dev server must be allowed to read them.
  server: { fs: { allow: [".."] } },
});
