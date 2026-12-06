// The tray's effects in the real app (ADR-0029): closing the main window keeps NGZ running,
// started at login (`--hidden`) it opens with no window, and `Mod+Q` quits. The tray icon
// itself and the quick-capture key come with M1.14. Run with `pnpm e2e`, which builds first.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, _electron as electron, expect, test } from "@playwright/test";

const mainScript = join(import.meta.dirname, "..", "out", "main", "index.js");

let userData: string;
let app: ElectronApplication | undefined;

test.beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), "ngz-e2e-tray-"));
  // The close note has been seen, so no dialog waits for a click.
  await writeFile(
    join(userData, "settings.json"),
    JSON.stringify({ language: "en", closeNoteShown: true }),
  );
});

test.afterEach(async () => {
  await app?.close();
  app = undefined;
  await rm(userData, { recursive: true, force: true });
});

async function launch(extraArgs: string[] = []): Promise<ElectronApplication> {
  const env: Record<string, string> = {};
  const skip = ["ELECTRON_RENDERER_URL", "NGZ_VAULT", "NGZ_LANGUAGE"];
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !skip.includes(key)) env[key] = value;
  }
  app = await electron.launch({
    args: [mainScript, ...extraArgs],
    env: { ...env, NGZ_USER_DATA_DIR: userData },
  });
  return app;
}

const windowCount = (electronApp: ElectronApplication) =>
  electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);

test("closing the main window keeps NGZ running", async () => {
  const electronApp = await launch();
  await electronApp.firstWindow();
  await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
  await expect.poll(() => windowCount(electronApp)).toBe(0);
  // Still answering a second later: it did not quit.
  await new Promise((resolve) => setTimeout(resolve, 1000));
  expect(await windowCount(electronApp)).toBe(0);
});

test("started at login, NGZ opens with no window", async () => {
  const electronApp = await launch(["--hidden"]);
  await expect
    .poll(() => electronApp.evaluate(() => globalThis.ngzStartupReport !== undefined))
    .toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 1000));
  expect(await windowCount(electronApp)).toBe(0);
});

test("Mod+Q quits NGZ", async () => {
  const electronApp = await launch();
  const win = await electronApp.firstWindow();
  await expect(win.locator(".first-run")).toBeVisible();
  const closed = new Promise<void>((resolve) => electronApp.once("close", () => resolve()));
  // The app may be gone before the key comes back up, which ends the press with an error.
  await win.keyboard
    .press(process.platform === "darwin" ? "Meta+Q" : "Control+Q")
    .catch(() => undefined);
  await closed;
  app = undefined;
});
