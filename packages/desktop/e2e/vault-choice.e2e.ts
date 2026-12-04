// The first run's calls in the built app, without NGZ_VAULT (ADR-0022): no vault at first; a
// new vault made in the folder "picked" in the system dialog, which the test answers in the
// main process; a project and an entry saved; and the vault opened again after a restart.
// Then the same through the first-run screens, by keyboard only.
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, _electron as electron, expect, test } from "@playwright/test";

const mainScript = join(import.meta.dirname, "..", "out", "main", "index.js");

type BridgeWindow = { ngz: { call(method: string, input: unknown): Promise<unknown> } };

let tmp: string;
let userData: string;

function launch(): Promise<ElectronApplication> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== "ELECTRON_RENDERER_URL" && key !== "NGZ_VAULT") {
      env[key] = value;
    }
  }
  return electron.launch({ args: [mainScript], env: { ...env, NGZ_USER_DATA_DIR: userData } });
}

/** Makes the next system folder dialogs answer `folder` without showing anything. */
async function answerDialogs(app: ElectronApplication, folder: string): Promise<void> {
  await app.evaluate(({ dialog }, picked) => {
    dialog.showOpenDialog = (async () => ({
      canceled: false,
      filePaths: [picked],
    })) as unknown as typeof dialog.showOpenDialog;
  }, folder);
}

async function call(app: ElectronApplication, method: string, input: unknown): Promise<unknown> {
  const win = await app.firstWindow();
  return win.evaluate(
    ([m, i]) => (globalThis as unknown as BridgeWindow).ngz.call(m as string, i),
    [method, input] as const,
  );
}

test.beforeAll(async () => {
  tmp = await mkdtemp(join(tmpdir(), "ngz-e2e-choice-"));
  userData = join(tmp, "user-data");
});

test.afterAll(async () => {
  await rm(tmp, { recursive: true, force: true });
});

test("creates a vault on first run and opens it again after a restart", async () => {
  const folder = join(tmp, "My NGZ");
  const first = await launch();
  try {
    expect(await call(first, "vault.status", {})).toEqual({
      ok: true,
      value: { state: "none" },
    });
    await answerDialogs(first, folder);
    expect(await call(first, "vault.create", { folder: "pick", dialogTitle: "New" })).toEqual({
      ok: true,
      value: { outcome: "opened", status: { state: "open", path: folder, from: "settings" } },
    });
    expect(await call(first, "project.add", { slug: "demo", name: "Demo" })).toMatchObject({
      ok: true,
      value: { path: "projects/demo.md" },
    });
    expect(
      await call(first, "entry.capture", { text: "#demo !d launch moves to March" }),
    ).toMatchObject({ ok: true, value: { entry: { project: "demo", type: "decision" } } });
  } finally {
    await first.close();
  }
  expect((await readdir(join(folder, "projects"))).sort()).toEqual(["demo.md"]);

  const second = await launch();
  try {
    expect(await call(second, "vault.status", {})).toEqual({
      ok: true,
      value: { state: "open", path: folder, from: "settings" },
    });
  } finally {
    await second.close();
  }
});

test("walks through the first-run screens by keyboard", async () => {
  const folder = join(tmp, "Keyboard vault");
  userData = join(tmp, "user-data-keyboard"); // a fresh app: no vault remembered
  const app = await launch();
  try {
    const win = await app.firstWindow();
    await expect(win.getByRole("button", { name: /Make a new vault/ })).toBeVisible();
    await answerDialogs(app, folder);
    // Mod is Cmd on macOS and Ctrl elsewhere.
    await win.keyboard.press("ControlOrMeta+KeyN");
    // The projects step: the slug fills in from the name.
    const name = win.getByLabel("Project name").first();
    await expect(name).toBeFocused();
    await name.fill("Atlas launch");
    await expect(win.getByLabel("Short name").first()).toHaveValue("atlas-launch");
    await win.keyboard.press("ControlOrMeta+Shift+Enter");
    // The guided entry: the suggestion uses the project just made; Enter saves it.
    const entry = win.getByRole("textbox", { name: "Entry", exact: true });
    await expect(entry).toHaveValue("#atlas-launch !d launch moves to March");
    await expect(entry).toBeFocused();
    await win.keyboard.press("Enter");
    await expect(win.getByRole("status")).toContainText("entries/");
    await win.keyboard.press("ControlOrMeta+Shift+Enter");
    await expect(win.locator(".version")).toBeVisible();
  } finally {
    await app.close();
  }
  expect(await readdir(join(folder, "projects"))).toEqual(["atlas-launch.md"]);
});
