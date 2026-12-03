// End-to-end tests drive the built Electron app. They run one at a time against one app.
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  testMatch: "*.e2e.ts",
  workers: 1,
  timeout: 30_000,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
});
