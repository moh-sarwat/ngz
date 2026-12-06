// Watches a temp folder. File system events arrive at their own pace on each OS, so tests
// wait for what they expect (vi.waitFor) instead of sleeping a fixed time.
import { access, mkdir, mkdtemp, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isSkippedPath, type VaultWatcher, WATCH_PROBE, watchVault } from "./vault-watcher.js";

let vault: string;
let watcher: VaultWatcher | undefined;
let batches: string[][];
let errors: unknown[];

async function write(rel: string, text = "x"): Promise<void> {
  await mkdir(dirname(join(vault, rel)), { recursive: true });
  await writeFile(join(vault, rel), text, "utf8");
}

async function start(onChange?: (paths: string[]) => void | Promise<void>): Promise<void> {
  watcher = await watchVault({
    vault,
    settleMs: 50,
    onChange: async (paths) => {
      batches.push(paths);
      await onChange?.(paths);
    },
    onError: (error) => errors.push(error),
  });
}

/**
 * Every path reported so far, but ngz.yaml: each test writes it just before watching, and
 * macOS can still report it a moment later.
 */
const seen = () => [...new Set(batches.flat())].filter((p) => p !== "ngz.yaml").sort();
const waitFor = (check: () => void) => vi.waitFor(check, { timeout: 5000, interval: 25 });

beforeEach(async () => {
  vault = await mkdtemp(join(tmpdir(), "ngz-watch-"));
  await write("ngz.yaml", "format: 1\n");
  await mkdir(join(vault, "entries"), { recursive: true });
  batches = [];
  errors = [];
});

afterEach(async () => {
  await watcher?.close();
  watcher = undefined;
  await rm(vault, { recursive: true, force: true });
});

// Each wait below may take up to 5 s, and a test can wait more than once; the default 5 s for the
// whole test was too short on slow CI runners (macOS).
describe("watchVault", { timeout: 15_000 }, () => {
  it("reports files added, changed and removed, from the vault root with /", async () => {
    await write("entries/2026/12/a.md", "one");
    await start();
    await write("entries/2026/12/b.md");
    await waitFor(() => expect(seen()).toContain("entries/2026/12/b.md"));
    await write("entries/2026/12/a.md", "two");
    await waitFor(() => expect(seen()).toContain("entries/2026/12/a.md"));
    batches = [];
    await unlink(join(vault, "entries/2026/12/b.md"));
    await waitFor(() => expect(seen()).toContain("entries/2026/12/b.md"));
    expect(errors).toEqual([]);
  });

  it("does not report files that were there before it started", async () => {
    await write("entries/old.md");
    // macOS can report a file written a moment before watching began; give it time to pass.
    await new Promise((r) => setTimeout(r, 1000));
    await start();
    await write("people.yaml", "[]\n");
    await waitFor(() => expect(seen()).toContain("people.yaml"));
    expect(seen()).not.toContain("entries/old.md");
  });

  it("groups changes made close together into one batch", async () => {
    await start();
    await Promise.all(["a", "b", "c"].map((n) => write(`entries/${n}.md`)));
    const ours = ["entries/a.md", "entries/b.md", "entries/c.md"];
    await waitFor(() => expect(seen()).toEqual(expect.arrayContaining(ours)));
    // macOS may also report a file written just before watching began (ngz.yaml), so only
    // the batches holding this test's files are counted.
    expect(batches.filter((b) => b.some((p) => ours.includes(p)))).toHaveLength(1);
  });

  it("skips .ngz, .trash and .git", async () => {
    await start();
    await write(".ngz/tmp/123.tmp");
    await write(".trash/entries/x.md");
    await write(".git/index");
    await write("entries/marker.md");
    await waitFor(() => expect(seen()).toContain("entries/marker.md"));
    expect(seen().filter((p) => /^\.(ngz|trash|git)(\/|$)/.test(p))).toEqual([]);
  });

  it("is watching once started: never reports its probe, and leaves none behind", async () => {
    await start();
    // Written at once after start: macOS used to miss this (see confirmWatching).
    await write("entries/first.md");
    await waitFor(() => expect(seen()).toContain("entries/first.md"));
    await expect(access(join(vault, WATCH_PROBE))).rejects.toThrow();
    expect(batches.flat().filter((p) => p.startsWith(".ngz"))).toEqual([]);
  });

  it("never runs onChange twice at once, and keeps changes seen meanwhile", async () => {
    let active = 0;
    let most = 0;
    let release: (() => void) | undefined;
    await start(async () => {
      active++;
      most = Math.max(most, active);
      if (release === undefined) await new Promise<void>((r) => (release = r));
      active--;
    });
    await write("entries/first.md");
    await waitFor(() => expect(release).toBeDefined());
    await write("entries/second.md");
    await new Promise((r) => setTimeout(r, 150));
    expect(seen()).toEqual(["entries/first.md"]);
    release?.();
    await waitFor(() => expect(seen()).toContain("entries/second.md"));
    expect(most).toBe(1);
  });

  it("reports a failing onChange and goes on watching", async () => {
    await start((paths) => {
      if (paths.includes("entries/bad.md")) throw new Error("boom");
    });
    // macOS can miss a write made just after watching began (CI, 4 and 6 Dec 2026), so the
    // file is written again every 500 ms until an error comes: far apart enough for the
    // watcher's settle time to pass, which each new event restarts. macOS can also report one
    // write twice (added, then changed), each time in its own batch, so onChange may fail
    // more than once: the test waits for at least one error, not exactly one.
    let n = 0;
    let lastWrite = 0;
    await waitFor(async () => {
      if (errors.length === 0 && Date.now() - lastWrite >= 500) {
        lastWrite = Date.now();
        await write("entries/bad.md", `x${n++}`);
      }
      expect(errors.length).toBeGreaterThan(0);
    });
    expect(errors.every((e) => e instanceof Error && e.message === "boom")).toBe(true);
    await write("entries/good.md");
    await waitFor(() => expect(seen()).toContain("entries/good.md"));
  });

  it("reports nothing after close", async () => {
    await start();
    await watcher?.close();
    watcher = undefined;
    await write("entries/late.md");
    await new Promise((r) => setTimeout(r, 200));
    expect(batches).toEqual([]);
  });
});

describe("isSkippedPath", () => {
  it.each([
    [".ngz/index.sqlite", true],
    [".ngz", true],
    [".trash/entries/x.md", true],
    [".git/HEAD", true],
    ["..\\outside.md", true],
    ["entries/2026/12/a.md", false],
    [".ngzfile.md", false],
    ["people.yaml", false],
  ])("%s → %s", (rel, skipped) => {
    expect(isSkippedPath(rel)).toBe(skipped);
  });
});
