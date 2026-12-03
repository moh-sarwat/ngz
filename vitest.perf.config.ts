import { defineConfig } from "vitest/config";

// Timing checks (`*.perf.ts`), run by `pnpm perf` after `pnpm test` and one file at a time,
// so no other test competes for the disk and CPU while they are timed.
export default defineConfig({
  test: { include: ["packages/*/src/**/*.perf.ts"], fileParallelism: false },
});
