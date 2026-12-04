import { readdirSync } from "node:fs";
import { defineConfig } from "vitest/config";

// One project per package, reading tests from src/ only: `tsc -b` also emits compiled copies
// of the tests into each package's dist/, which must not run a second time.
const packages = readdirSync("packages", { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => ({
    test: {
      name: `@ngz/${e.name}`,
      root: `packages/${e.name}`,
      include: ["src/**/*.test.{ts,tsx}"],
    },
  }));

export default defineConfig({
  test: {
    projects: [...packages, { test: { name: "repo", include: ["scripts/**/*.test.ts"] } }],
  },
});
