// Git backup in the built app (ADR-0032): turned on through the API, it makes a repository and
// the first commit; an entry saved just before quitting is committed on the way out; and it is
// still on after a restart. Skipped where `git` is not installed. Git runs with an empty
// global config, so this machine's own settings can't change the result.
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, _electron as electron, expect, test } from "@playwright/test";

const mainScript = join(import.meta.dirname, "..", "out", "main", "index.js");
const hasGit = spawnSync("git", ["--version"]).status === 0;

type BridgeWindow = { ngz: { call(method: string, input: unknown): Promise<unknown> } };

let tmp: string;
let userData: string;
let gitConfig: string;

function launch(): Promise<ElectronApplication> {
  const env: Record<string, string> = {};
  const skip = ["ELECTRON_RENDERER_URL", "NGZ_VAULT", "NGZ_LANGUAGE"];
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !skip.includes(key)) env[key] = value;
  }
  return electron.launch({
    args: [mainScript],
    env: {
      ...env,
      NGZ_USER_DATA_DIR: userData,
      GIT_CONFIG_GLOBAL: gitConfig,
      GIT_CONFIG_NOSYSTEM: "1",
    },
  });
}

async function call(app: ElectronApplication, method: string, input: unknown): Promise<unknown> {
  const win = await app.firstWindow();
  return win.evaluate(
    ([m, i]) => (globalThis as unknown as BridgeWindow).ngz.call(m as string, i),
    [method, input] as const,
  );
}

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GIT_CONFIG_GLOBAL: gitConfig, GIT_CONFIG_NOSYSTEM: "1" },
  });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

test.beforeAll(async () => {
  tmp = await mkdtemp(join(tmpdir(), "ngz-e2e-backup-"));
  userData = join(tmp, "user-data");
  gitConfig = join(tmp, "gitconfig");
  await writeFile(gitConfig, "");
});

test.afterAll(async () => {
  await rm(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test("Git backup commits the vault, again on quit, and stays on after a restart", async () => {
  test.skip(!hasGit, "git is not installed");
  const folder = join(tmp, "vault");
  const first = await launch();
  try {
    await first.evaluate(({ dialog }, picked) => {
      dialog.showOpenDialog = (async () => ({
        canceled: false,
        filePaths: [picked],
      })) as unknown as typeof dialog.showOpenDialog;
    }, folder);
    expect(
      await call(first, "vault.create", { folder: "pick", dialogTitle: "Pick" }),
    ).toMatchObject({ ok: true });
    expect(await call(first, "backup.status", {})).toEqual({ ok: true, value: { state: "off" } });

    expect(await call(first, "backup.set", { on: true })).toMatchObject({
      ok: true,
      value: { state: "on", lastCommit: expect.any(String) },
    });
    expect(git(folder, "rev-list", "--count", "HEAD")).toBe("1");
    expect(await readFile(join(folder, ".gitignore"), "utf8")).toBe(".ngz/\n");

    expect(await call(first, "entry.capture", { text: "backed up before quitting" })).toMatchObject(
      {
        ok: true,
      },
    );
    // The watcher hears of the save (it waits 100 ms for changes to settle).
    await new Promise((resolve) => setTimeout(resolve, 600));
  } finally {
    await first.close();
  }
  // The commit waiting for its minute ran on the way out.
  expect(git(folder, "rev-list", "--count", "HEAD")).toBe("2");
  expect(git(folder, "log", "-1", "--format=%s")).toBe("NGZ backup: 1 file changed");

  const second = await launch();
  try {
    await expect
      .poll(async () => call(second, "backup.status", {}))
      .toMatchObject({ ok: true, value: { state: "on" } });
  } finally {
    await second.close();
  }
});
