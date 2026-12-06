// Git backup against the real `git`, in temp folders; skipped where `git` is not installed
// (ADR-0017). Git runs with an empty global config, so this machine's own (signing, identity,
// hooks) can't change what the tests see.
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type BackupStatus, NgzError } from "@ngz/contracts";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GitBackup, type RunGit, runGit } from "./git-backup.js";

const hasGit = spawnSync("git", ["--version"]).status === 0;

/** Runs git in `cwd` for the test's own checks, and returns what it printed. */
function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

function commitCount(vault: string): number {
  return Number(git(vault, "rev-list", "--count", "HEAD"));
}

describe.skipIf(!hasGit)("GitBackup with git", () => {
  let root: string;
  let vault: string;
  let statuses: BackupStatus[];
  let log: ReturnType<typeof vi.fn<(message: string, error: unknown) => void>>;
  const saved = { global: process.env.GIT_CONFIG_GLOBAL, system: process.env.GIT_CONFIG_NOSYSTEM };

  beforeAll(async () => {
    const config = join(await mkdtemp(join(tmpdir(), "ngz-gitconfig-")), "gitconfig");
    await writeFile(config, "");
    process.env.GIT_CONFIG_GLOBAL = config;
    process.env.GIT_CONFIG_NOSYSTEM = "1";
  });

  afterAll(() => {
    restore("GIT_CONFIG_GLOBAL", saved.global);
    restore("GIT_CONFIG_NOSYSTEM", saved.system);
  });

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "ngz-backup-"));
    vault = join(root, "vault");
    await mkdir(join(vault, "entries", "2026", "12"), { recursive: true });
    await mkdir(join(vault, ".ngz"), { recursive: true });
    await writeFile(join(vault, "ngz.yaml"), "format: 1\n");
    await writeFile(join(vault, "entries", "2026", "12", "a.md"), "---\nv: 1\n---\nfirst\n");
    await writeFile(join(vault, ".ngz", "index.sqlite"), "index");
    statuses = [];
    log = vi.fn<(message: string, error: unknown) => void>();
  });

  afterEach(async () => {
    // Windows may still hold the folder for a moment after the last git exits.
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  function backup(options: { delayMs?: number; git?: RunGit } = {}): GitBackup {
    return new GitBackup({
      vault,
      onStatus: (status) => statuses.push(status),
      log,
      delayMs: options.delayMs ?? 30,
      git: options.git,
    });
  }

  it("turning on makes a repository, keeps .ngz/ out and commits the vault", async () => {
    const status = await backup().turnOn();
    expect(status).toMatchObject({ state: "on", lastCommit: expect.any(String) });
    expect(status).not.toHaveProperty("failure");
    expect(await readFile(join(vault, ".gitignore"), "utf8")).toBe(".ngz/\n");
    expect(git(vault, "ls-files").split("\n").sort()).toEqual([
      ".gitignore",
      "entries/2026/12/a.md",
      "ngz.yaml",
    ]);
    expect(git(vault, "log", "-1", "--format=%s|%an|%ae")).toBe(
      "NGZ backup: 3 files changed|NGZ|ngz@localhost",
    );
    expect(statuses.at(-1)).toEqual(status);
  });

  it("uses a repository already there, and the name and email set in it", async () => {
    git(vault, "init", "--quiet");
    git(vault, "config", "user.name", "Sara");
    git(vault, "config", "user.email", "sara@example.com");
    await backup().turnOn();
    expect(git(vault, "log", "-1", "--format=%an|%ae")).toBe("Sara|sara@example.com");
  });

  it("adds the .ngz/ line at the end of a .gitignore, leaving the rest as it was", async () => {
    await writeFile(join(vault, ".gitignore"), "# mine\r\n*.bak");
    await backup().turnOn();
    expect(await readFile(join(vault, ".gitignore"), "utf8")).toBe("# mine\r\n*.bak\n.ngz/\n");
  });

  it("leaves a .gitignore alone when it already keeps .ngz out", async () => {
    await writeFile(join(vault, ".gitignore"), "/.ngz\n");
    await backup().turnOn();
    expect(await readFile(join(vault, ".gitignore"), "utf8")).toBe("/.ngz\n");
    expect(git(vault, "ls-files")).not.toContain(".ngz");
  });

  it("stops tracking .ngz/ if it was committed before", async () => {
    git(vault, "init", "--quiet");
    git(vault, "add", "--all");
    git(vault, "-c", "user.name=x", "-c", "user.email=x@x", "commit", "--quiet", "-m", "all");
    await backup().turnOn();
    expect(git(vault, "ls-files")).not.toContain(".ngz");
    // Untracked, never deleted.
    expect(await readFile(join(vault, ".ngz", "index.sqlite"), "utf8")).toBe("index");
  });

  it("refuses a vault inside another repository, and stays off", async () => {
    git(root, "init", "--quiet");
    const b = backup();
    await expect(b.turnOn()).rejects.toMatchObject({ code: "GIT_NESTED_REPO" });
    expect(b.status()).toEqual({ state: "off" });
    expect(spawnSync("git", ["rev-parse", "--show-prefix"], { cwd: vault }).stdout.toString()).toBe(
      "vault/\n",
    );
  });

  it("commits once, a while after the last of several changes", async () => {
    const b = backup({ delayMs: 80 });
    await b.turnOn();
    await writeFile(join(vault, "entries", "2026", "12", "b.md"), "two\n");
    b.changed();
    await writeFile(join(vault, "entries", "2026", "12", "c.md"), "three\n");
    b.changed();
    expect(commitCount(vault)).toBe(1);
    await vi.waitFor(() => expect(commitCount(vault)).toBe(2), { timeout: 3000 });
    expect(git(vault, "log", "-1", "--format=%s")).toBe("NGZ backup: 2 files changed");
  });

  it("makes no commit when nothing changed", async () => {
    const b = backup();
    await b.turnOn();
    b.changed();
    await b.close();
    expect(commitCount(vault)).toBe(1);
  });

  it("commits what is waiting when it closes", async () => {
    const b = backup({ delayMs: 60_000 });
    await b.turnOn();
    await writeFile(join(vault, "entries", "2026", "12", "b.md"), "two\n");
    b.changed();
    await b.close();
    expect(commitCount(vault)).toBe(2);
  });

  it("does nothing on changes once turned off; the commits stay", async () => {
    const b = backup();
    await b.turnOn();
    expect(b.turnOff()).toEqual({ state: "off" });
    await writeFile(join(vault, "entries", "2026", "12", "b.md"), "two\n");
    b.changed();
    await b.close();
    expect(commitCount(vault)).toBe(1);
  });

  it("shows a failed commit, then clears it when the next one works", async () => {
    const b = backup({ delayMs: 50 });
    await b.turnOn();
    // Another Git holds the index: `git add` fails until the lock goes.
    const lock = join(vault, ".git", "index.lock");
    await writeFile(lock, "");
    await writeFile(join(vault, "entries", "2026", "12", "b.md"), "two\n");
    b.changed();
    await vi.waitFor(() => expect(b.status()).toHaveProperty("failure.code", "GIT_FAILED"), {
      timeout: 3000,
    });
    expect(b.status()).toHaveProperty("failure.message", expect.stringContaining("index.lock"));
    expect(log).toHaveBeenCalled();
    await rm(lock);
    await vi.waitFor(() => expect(b.status()).not.toHaveProperty("failure"), { timeout: 3000 });
    expect(commitCount(vault)).toBe(2);
    await b.close();
  });

  it("turning on fails and stays off when the first commit fails", async () => {
    git(vault, "init", "--quiet");
    await writeFile(join(vault, ".git", "index.lock"), "");
    const b = backup();
    await expect(b.turnOn()).rejects.toMatchObject({ code: "GIT_FAILED" });
    expect(b.status()).toEqual({ state: "off" });
  });

  it("resuming at start never throws: a failure is shown and tried again", async () => {
    git(root, "init", "--quiet");
    const b = backup({ delayMs: 60_000 });
    const status = await b.resume();
    expect(status).toMatchObject({ state: "on", failure: { code: "GIT_NESTED_REPO" } });
    b.turnOff();
  });

  it("runGit reports Git's own failure as a result, not a throw", async () => {
    const result = await runGit(["rev-parse", "--show-prefix"], vault);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toMatch(/not a git repository/i);
  });
});

describe("GitBackup without git", () => {
  it("turning on fails with GIT_NOT_FOUND and stays off", async () => {
    const missing: RunGit = () =>
      Promise.reject(new NgzError("GIT_NOT_FOUND", "git is not installed"));
    const b = new GitBackup({ vault: tmpdir(), onStatus: () => {}, log: () => {}, git: missing });
    await expect(b.turnOn()).rejects.toMatchObject({ code: "GIT_NOT_FOUND" });
    expect(b.status()).toEqual({ state: "off" });
  });
});

function restore(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
