// The `?` cheat sheet in the real app: it opens with the key, closes with Esc, and keeps key
// names left to right when the UI switches to Arabic. Run with `pnpm e2e`, which builds first.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, _electron as electron, expect, test } from "@playwright/test";

const mainScript = join(import.meta.dirname, "..", "out", "main", "index.js");

// This file is compiled without the DOM types, so the page is typed by hand.
type Globals = { ngz?: { call(method: string, input: unknown): Promise<unknown> } };

let app: ElectronApplication;
let userData: string;

test.beforeAll(async () => {
  userData = await mkdtemp(join(tmpdir(), "ngz-e2e-keys-"));
  const env: Record<string, string> = {};
  const skip = ["ELECTRON_RENDERER_URL", "NGZ_VAULT", "NGZ_LANGUAGE"];
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !skip.includes(key)) env[key] = value;
  }
  app = await electron.launch({ args: [mainScript], env: { ...env, NGZ_USER_DATA_DIR: userData } });
});

test.afterAll(async () => {
  await app?.close();
  await rm(userData, { recursive: true, force: true });
});

/** The window, loaded and in English whatever the OS language is. */
async function englishWindow() {
  const win = await app.firstWindow();
  await win.evaluate(() =>
    (globalThis as unknown as Globals).ngz?.call("settings.set", { language: "en" }),
  );
  await win.reload();
  await expect(win.locator(".first-run")).toBeVisible(); // no vault: the first-run screen
  return win;
}

test("? opens the cheat sheet and Esc closes it", async () => {
  const win = await englishWindow();
  await win.keyboard.press("Shift+Slash");
  const sheet = win.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText("Go to a project");
  await win.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
});

test("after switching to Arabic the sheet is right to left, key names left to right", async () => {
  const win = await englishWindow();
  await win.keyboard.press("ControlOrMeta+Shift+KeyL");
  await expect(win.locator("html")).toHaveAttribute("dir", "rtl");
  await win.keyboard.press("Shift+Slash");
  const sheet = win.getByRole("dialog", { name: "اختصارات لوحة المفاتيح" });
  await expect(sheet).toBeVisible();
  // The language switch: other rows say "التبديل" (switch) too, only this one names Arabic.
  const chord = sheet.locator(".sheet-row", { hasText: "التبديل بين العربية" }).locator(".chord");
  await expect(chord).toHaveAttribute("dir", "ltr");
  // Mod is Cmd on macOS.
  await expect(chord).toHaveText(process.platform === "darwin" ? "Shift+Cmd+L" : "Ctrl+Shift+L");
});
