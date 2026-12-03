// Bundles the CLI and the workspace packages it uses into one file, build/ngz.js (ADR-0013).
// better-sqlite3 stays outside: it loads a native binary, so Node must require it from disk.
import { builtinModules } from "node:module";
import { defineConfig } from "vite";

export default defineConfig({
  build: {
    ssr: "src/bin.ts",
    outDir: "build",
    emptyOutDir: true,
    target: "node24",
    minify: false,
    sourcemap: true,
    rollupOptions: {
      external: ["better-sqlite3", ...builtinModules, ...builtinModules.map((m) => `node:${m}`)],
      output: { entryFileNames: "ngz.js", format: "es" },
    },
  },
  ssr: { noExternal: true },
});
