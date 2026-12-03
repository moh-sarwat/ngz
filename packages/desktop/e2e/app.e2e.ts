// Launches the built app (out/) once and checks the window is up and locked down.
// Run with `pnpm e2e`, which builds first.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, _electron as electron, expect, test } from "@playwright/test";

const mainScript = join(import.meta.dirname, "..", "out", "main", "index.js");

let app: ElectronApplication;
let userData: string;

test.beforeAll(async () => {
  userData = await mkdtemp(join(tmpdir(), "ngz-e2e-"));
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== "ELECTRON_RENDERER_URL") env[key] = value;
  }
  app = await electron.launch({ args: [mainScript], env: { ...env, NGZ_USER_DATA_DIR: userData } });
});

test.afterAll(async () => {
  await app?.close();
  await rm(userData, { recursive: true, force: true });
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
