// Builds the main process (src/main) and the UI (packages/ui) into out/. There is no preload
// yet: the typed bridge arrives in M1.2.
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";
import type { Plugin } from "vite";
import { contentSecurityPolicy } from "./src/main/security.js";

const ui = resolve(import.meta.dirname, "../ui");

/**
 * Writes the CSP into the built index.html as well. The app scheme already sends it as a header;
 * the <meta> copy keeps it in force if the page is ever loaded another way. Build only: the dev
 * server gets its looser policy from the main process.
 */
function cspMeta(): Plugin {
  // frame-ancestors has no effect in a <meta> tag and Chromium warns about it; the header has it.
  const policy = contentSecurityPolicy()
    .split("; ")
    .filter((d) => !d.startsWith("frame-ancestors"))
    .join("; ");
  return {
    name: "ngz-csp-meta",
    apply: "build",
    transformIndexHtml: () => [
      {
        tag: "meta",
        attrs: { "http-equiv": "Content-Security-Policy", content: policy },
        injectTo: "head-prepend",
      },
    ],
  };
}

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
    plugins: [react(), cspMeta()],
    build: {
      outDir: resolve(import.meta.dirname, "out/renderer"),
      rollupOptions: { input: resolve(ui, "index.html") },
    },
  },
});
