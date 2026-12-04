// Launches the built app (out/) once and checks the window is up and locked down.
// Run with `pnpm e2e`, which builds first.
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, _electron as electron, expect, test } from "@playwright/test";

const mainScript = join(import.meta.dirname, "..", "out", "main", "index.js");

let app: ElectronApplication;
let userData: string;
let vault: string;

test.beforeAll(async () => {
  userData = await mkdtemp(join(tmpdir(), "ngz-e2e-"));
  // The app opens the vault named by NGZ_VAULT: a temp copy of the example, never a real one.
  vault = await mkdtemp(join(tmpdir(), "ngz-e2e-vault-"));
  await cp(join(import.meta.dirname, "..", "..", "..", "examples", "vault"), vault, {
    recursive: true,
  });
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== "ELECTRON_RENDERER_URL") env[key] = value;
  }
  app = await electron.launch({
    args: [mainScript],
    env: { ...env, NGZ_USER_DATA_DIR: userData, NGZ_VAULT: vault },
  });
});

test.afterAll(async () => {
  await app?.close();
  await rm(userData, { recursive: true, force: true });
  await rm(vault, { recursive: true, force: true });
});

test("opens one window showing the UI from the app scheme", async () => {
  const win = await app.firstWindow();
  await expect(win.locator("h1")).toHaveText("NGZ");
  expect(win.url()).toBe("ngz-app://app/index.html");
  expect(app.windows()).toHaveLength(1);
});

test("loads SQLite with FTS5 in the main process", async () => {
  const report = await app.evaluate(() => globalThis.ngzStartupReport);
  expect(report?.fts5).toBe(true);
  expect(report?.sqliteVersion).toMatch(/^3\.\d+\.\d+$/);
});

test("the page runs in a sandboxed process", async () => {
  // Electron reports `sandboxed` on Windows and macOS only; Linux leaves it out.
  const renderers = await app.evaluate(({ app: electronApp }) =>
    electronApp.getAppMetrics().filter((m) => m.type === "Tab"),
  );
  expect(renderers.length).toBeGreaterThan(0);
  for (const r of renderers) expect(r.sandboxed).not.toBe(false);
});

test("the page cannot reach Node", async () => {
  const win = await app.firstWindow();
  const globals = await win.evaluate(() => {
    const g: Record<string, unknown> = globalThis as unknown as Record<string, unknown>;
    return [typeof g.require, typeof g.process, typeof g.module, typeof g.Buffer];
  });
  expect(globals).toEqual(["undefined", "undefined", "undefined", "undefined"]);
});

test("the app serves its pages with the CSP", async () => {
  const csp = await app.evaluate(async ({ net }) => {
    const response = await net.fetch("ngz-app://app/index.html");
    return response.headers.get("content-security-policy");
  });
  expect(csp).toContain("script-src 'self'");
  expect(csp).not.toContain("unsafe");
});

test("the CSP blocks inline scripts and remote requests", async () => {
  // Code sent by Playwright runs through DevTools, which the CSP does not cover, so the test
  // adds an inline <script> to the page and checks the page refuses to run it.
  type Doc = {
    createElement(tag: string): { textContent: string };
    head: { append(node: unknown): void };
  };
  const win = await app.firstWindow();
  const inlineRan = await win.evaluate(() => {
    const g = globalThis as unknown as { document: Doc; ngzInlineRan?: boolean };
    const script = g.document.createElement("script");
    script.textContent = "globalThis.ngzInlineRan = true";
    g.document.head.append(script);
    return g.ngzInlineRan === true;
  });
  expect(inlineRan).toBe(false);
  const fetchResult = await win.evaluate(() =>
    fetch("https://example.com/").then(
      () => "fetched",
      () => "blocked",
    ),
  );
  expect(fetchResult).toBe("blocked");
});

// The page's view of the preload bridge, typed by hand: this file has no DOM types.
type BridgeWindow = {
  ngz?: {
    call(method: unknown, input: unknown): Promise<unknown>;
    on(event: string, listener: (payload: unknown) => void): () => void;
  };
  ngzEvents?: unknown[];
};

test("the bridge offers exactly call and on", async () => {
  const win = await app.firstWindow();
  const keys = await win.evaluate(() =>
    Object.keys((globalThis as unknown as BridgeWindow).ngz ?? {}),
  );
  expect(keys.sort()).toEqual(["call", "on"]);
});

test("the UI shows the version it got through the bridge", async () => {
  const win = await app.firstWindow();
  const version = await app.evaluate(({ app: electronApp }) => electronApp.getVersion());
  await expect(win.locator(".version")).toHaveText(version);
  await expect(win.locator(".error")).toHaveCount(0);
});

test("calls are answered, and bad calls refused with a code", async () => {
  const win = await app.firstWindow();
  const results = await win.evaluate(async () => {
    const ngz = (globalThis as unknown as BridgeWindow).ngz;
    if (ngz === undefined) throw new Error("no bridge");
    return [
      await ngz.call("app.info", {}),
      await ngz.call("app.info", { extra: true }),
      await ngz.call("vault.deleteEverything", {}),
      await ngz.call(42, {}),
    ];
  });
  expect(results[0]).toMatchObject({ ok: true, value: { sqlite: { fts5: true } } });
  expect(results[1]).toMatchObject({ ok: false, error: { code: "API_INPUT_INVALID" } });
  expect(results[2]).toMatchObject({ ok: false, error: { code: "API_UNKNOWN_CALL" } });
  expect(results[3]).toMatchObject({ ok: false, error: { code: "API_UNKNOWN_CALL" } });
});

test("events reach only the listeners for that event", async () => {
  const win = await app.firstWindow();
  await win.evaluate(() => {
    const g = globalThis as unknown as BridgeWindow;
    g.ngzEvents = [];
    g.ngz?.on("vault.changed", (payload) => g.ngzEvents?.push(payload));
  });
  await app.evaluate(({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0]?.webContents;
    contents?.send("ngz:event", "other.event", { paths: ["x.md"] });
    contents?.send("ngz:event", "vault.changed", { paths: ["projects/alpha.md"] });
  });
  await expect
    .poll(() => win.evaluate(() => (globalThis as unknown as BridgeWindow).ngzEvents))
    .toEqual([{ paths: ["projects/alpha.md"] }]);
});

test("the page loads without errors or CSP violations", async () => {
  // A CSP violation the page catches (such as zod probing `new Function`) is reported as a
  // `securitypolicyviolation` event, not always in the console. The init script runs before the
  // page's own code, so it sees everything from the start.
  type ViolationWindow = {
    ngzCspViolations?: string[];
    addEventListener(type: string, listener: (event: { violatedDirective: string }) => void): void;
  };
  const win = await app.firstWindow();
  await win.addInitScript(() => {
    const g = globalThis as unknown as ViolationWindow;
    g.ngzCspViolations = [];
    g.addEventListener("securitypolicyviolation", (e) =>
      g.ngzCspViolations?.push(e.violatedDirective),
    );
  });
  const errors: string[] = [];
  win.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await win.reload();
  await expect(win.locator(".version")).toBeVisible();
  const violations = await win.evaluate(
    () => (globalThis as unknown as ViolationWindow).ngzCspViolations,
  );
  expect(violations).toEqual([]);
  expect(errors).toEqual([]);
});

test("popups and navigation away from the app are refused", async () => {
  const win = await app.firstWindow();
  // This file is compiled without the DOM types, so the page's `window` is typed by hand.
  type Page = { open(url: string): unknown; location: { href: string } };
  const opened = await win.evaluate(
    () => (globalThis as unknown as Page).open("https://example.com/") === null,
  );
  expect(opened).toBe(true);
  await win.evaluate(() => {
    (globalThis as unknown as Page).location.href = "https://example.com/";
  });
  await win.waitForTimeout(300);
  expect(win.url()).toBe("ngz-app://app/index.html");
  expect(app.windows()).toHaveLength(1);
});

type Page = Awaited<ReturnType<ElectronApplication["firstWindow"]>>;

/** Starts recording vault.changed events in the page, from now on. */
async function recordChanges(win: Page): Promise<void> {
  await win.evaluate(() => {
    const g = globalThis as unknown as BridgeWindow;
    g.ngzEvents = [];
    g.ngz?.on("vault.changed", (payload) => g.ngzEvents?.push(payload));
  });
}

/** Every path in the vault.changed events recorded so far. The watcher may group several. */
function changedPaths(win: Page): Promise<string[]> {
  return win.evaluate(() =>
    ((globalThis as unknown as BridgeWindow).ngzEvents ?? []).flatMap(
      (e) => (e as { paths: string[] }).paths,
    ),
  );
}

test("a captured line is on disk when the call returns, and the UI hears of it", async () => {
  const win = await app.firstWindow();
  await recordChanges(win);
  const result = await win.evaluate(() =>
    (globalThis as unknown as BridgeWindow).ngz?.call("entry.capture", {
      text: "#atlas !n e2e capture check",
    }),
  );
  expect(result).toMatchObject({ ok: true, value: { entry: { type: "note", project: "atlas" } } });
  const path = (result as { value: { path: string } }).value.path;
  expect(await readFile(join(vault, path), "utf8")).toContain("e2e capture check");
  await expect.poll(() => changedPaths(win)).toContain(path);
});

test("a file written by another program reaches the UI as vault.changed", async () => {
  const win = await app.firstWindow();
  await recordChanges(win);
  const path = "entries/2026/12/2026-12-03T1200_note_01JECCCCCC.md";
  await writeFile(
    join(vault, path),
    [
      "---",
      "v: 1",
      "id: 01JECCCCCC0000000000000000",
      "type: note",
      "occurred: 2026-12-03T12:00:00+02:00",
      "created: 2026-12-03T12:00:00+02:00",
      "source: cli",
      "---",
      "from outside",
      "",
    ].join("\n"),
  );
  await expect.poll(() => changedPaths(win), { timeout: 10_000 }).toContain(path);
});
