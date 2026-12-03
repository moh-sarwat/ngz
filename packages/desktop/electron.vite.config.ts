// Builds the main process (src/main) and the UI (packages/ui) into out/. There is no preload
// yet: the typed bridge arrives in M1.2.
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";

const ui = resolve(import.meta.dirname, "../ui");

export default defineConfig({
  main: {
    build: {
      outDir: "out/main",
      // Workspace packages are TypeScript sources, so they are bundled. better-sqlite3 loads a
      // native binary and stays outside, required from node_modules at run time.
      externalizeDeps: { exclude: ["@ngz/contracts"] },
      rollupOptions: { input: { index: resolve(import.meta.dirname, "src/main/index.ts") } },
    },
  },
  renderer: {
    root: ui,
    plugins: [react()],
    build: {
      outDir: resolve(import.meta.dirname, "out/renderer"),
      rollupOptions: { input: resolve(ui, "index.html") },
    },
  },
});
