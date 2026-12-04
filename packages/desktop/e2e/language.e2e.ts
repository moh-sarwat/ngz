// The UI language in the real app (ADR-0020): NGZ_LANGUAGE starts it in Arabic, right to left,
// and a saved choice is written to the app's own settings folder, never the vault.
// Run with `pnpm e2e`, which builds first.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, _electron as electron, expect, test } from "@playwright/test";

const mainScript = join(import.meta.dirname, "..", "out", "main", "index.js");

let app: ElectronApplication;
let userData: string;

test.beforeAll(async () => {
  userData = await mkdtemp(join(tmpdir(), "ngz-e2e-lang-"));
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    // No vault: the language works without one.
    if (value !== undefined && key !== "ELECTRON_RENDERER_URL" && key !== "NGZ_VAULT") {
      env[key] = value;
    }
  }
  app = await electron.launch({
    args: [mainScript],
    env: { ...env, NGZ_USER_DATA_DIR: userData, NGZ_LANGUAGE: "ar" },
  });
});

test.afterAll(async () => {
  await app?.close();
  await rm(userData, { recursive: true, force: true });
});

// This file is compiled without the DOM types, so the page is typed by hand.
type PageGlobals = {
  document: { documentElement: { lang: string; dir: string } };
  ngz?: { call(method: string, input: unknown): Promise<unknown> };
};

test("NGZ_LANGUAGE=ar opens the UI in Arabic, right to left", async () => {
  const win = await app.firstWindow();
  await expect(win.locator(".first-run")).toBeVisible(); // no vault: the first-run screen
  const root = await win.evaluate(() => {
    const { lang, dir } = (globalThis as unknown as PageGlobals).document.documentElement;
    return { lang, dir };
  });
  expect(root).toEqual({ lang: "ar", dir: "rtl" });
});

test("a saved language goes to the app's settings folder", async () => {
  const win = await app.firstWindow();
  const result = await win.evaluate(() =>
    (globalThis as unknown as PageGlobals).ngz?.call("settings.set", { language: "en" }),
  );
  // NGZ_LANGUAGE still wins for this run; the choice is saved for the runs without it.
  expect(result).toEqual({ ok: true, value: { language: "ar" } });
  const saved = JSON.parse(await readFile(join(userData, "settings.json"), "utf8"));
  expect(saved).toEqual({ language: "en" });
});
