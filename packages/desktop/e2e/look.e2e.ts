// The look in the real app (docs/SPEC.md "Visual design"): the bundled Arabic font loads
// under the CSP, and the theme follows the OS's light or dark setting.
// Run with `pnpm e2e`, which builds first.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, _electron as electron, expect, test } from "@playwright/test";

const mainScript = join(import.meta.dirname, "..", "out", "main", "index.js");

let app: ElectronApplication;
let userData: string;

test.beforeAll(async () => {
  userData = await mkdtemp(join(tmpdir(), "ngz-e2e-look-"));
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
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
  document: {
    documentElement: unknown;
    fonts: { load(font: string, text: string): Promise<{ family: string; status: string }[]> };
  };
  getComputedStyle(element: unknown): {
    backgroundColor: string;
    color: string;
    fontFamily: string;
  };
};

function rootStyle() {
  const g = globalThis as unknown as PageGlobals;
  const s = g.getComputedStyle(g.document.documentElement);
  return { background: s.backgroundColor, color: s.color, font: s.fontFamily };
}

test("Arabic text uses the bundled IBM Plex Sans Arabic", async () => {
  const win = await app.firstWindow();
  await expect(win.locator(".first-run")).toBeVisible(); // no vault: the first-run screen
  const loaded = await win.evaluate(async () => {
    const faces = await (globalThis as unknown as PageGlobals).document.fonts.load(
      `600 15px "NGZ Arabic"`,
      "إنجز",
    );
    return faces.map((f) => [f.family, f.status]);
  });
  expect(loaded).toEqual([["NGZ Arabic", "loaded"]]);
  expect((await win.evaluate(rootStyle)).font).toMatch(/^"NGZ Arabic", system-ui/);
});

test("the theme follows the OS: light, then dark", async () => {
  const win = await app.firstWindow();
  await win.emulateMedia({ colorScheme: "light" });
  expect(await win.evaluate(rootStyle)).toMatchObject({
    background: "rgb(255, 255, 255)",
    color: "rgb(24, 24, 27)",
  });
  await win.emulateMedia({ colorScheme: "dark" });
  expect(await win.evaluate(rootStyle)).toMatchObject({
    background: "rgb(24, 24, 27)",
    color: "rgb(236, 236, 239)",
  });
});
