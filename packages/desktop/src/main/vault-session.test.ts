// The vault session with real temp folders and a real settings file. The folder dialog is a
// queue of answers; opening a vault is faked except in the last test, which uses the real
// vault service on a vault the session created.
import { access, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiCalls, NgzError, type VaultStatus } from "@ngz/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppSettingsStore } from "./app-settings.js";
import { VaultService } from "./vault-service.js";
import { type OpenVault, VaultSession } from "./vault-session.js";

let tmp: string;
let settingsFile: string;
let answers: (string | undefined)[];
let statuses: VaultStatus[];
let opened: FakeVault[];
let log: ReturnType<typeof vi.fn<(message: string, error: unknown) => void>>;

class FakeVault implements OpenVault {
  closed = false;
  constructor(readonly folder: string) {}
  async close() {
    this.closed = true;
  }
}

async function fakeOpen(folder: string): Promise<FakeVault> {
  try {
    await access(join(folder, "ngz.yaml"));
  } catch {
    throw new NgzError("VAULT_NOT_FOUND", `no ngz.yaml in ${folder}`);
  }
  if ((await readFile(join(folder, "ngz.yaml"), "utf8")).includes("broken")) {
    throw new NgzError("VAULT_FILE_INVALID", "ngz.yaml: broken");
  }
  const vault = new FakeVault(folder);
  opened.push(vault);
  return vault;
}

function session(envVault?: string) {
  return new VaultSession<FakeVault>({
    settings: new AppSettingsStore(settingsFile, log),
    envVault,
    pickFolder: async () => answers.shift(),
    openVault: fakeOpen,
    onStatus: (status) => statuses.push(status),
    log,
  });
}

async function makeVault(name: string, config = "format: 1\n"): Promise<string> {
  const folder = join(tmp, name);
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "ngz.yaml"), config);
  return folder;
}

const remembered = async () => JSON.parse(await readFile(settingsFile, "utf8")).vault;

beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), "ngz-session-"));
  settingsFile = join(tmp, "user-data", "settings.json");
  answers = [];
  statuses = [];
  opened = [];
  log = vi.fn<(message: string, error: unknown) => void>();
});

afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe("VaultSession at start", () => {
  it("has no vault on the first run", async () => {
    expect(await session().start()).toEqual({ state: "none" });
    expect(statuses).toEqual([]);
  });

  it("opens the remembered vault", async () => {
    const folder = await makeVault("v");
    await new AppSettingsStore(settingsFile, log).update({ vault: folder });
    const s = session();
    expect(await s.start()).toEqual({ state: "open", path: folder, from: "settings" });
    expect((await s.vault()).folder).toBe(folder);
  });

  it("reports a remembered vault that is gone, and keeps remembering it", async () => {
    const gone = join(tmp, "unplugged-drive");
    await new AppSettingsStore(settingsFile, log).update({ vault: gone });
    const s = session();
    expect(await s.start()).toMatchObject({ state: "failed", path: gone, code: "VAULT_NOT_FOUND" });
    await expect(s.vault()).rejects.toMatchObject({ code: "VAULT_NOT_OPEN" });
    expect(await remembered()).toBe(gone);
  });

  it("opens NGZ_VAULT instead, without remembering it", async () => {
    const saved = await makeVault("saved");
    const env = await makeVault("env");
    await new AppSettingsStore(settingsFile, log).update({ vault: saved });
    expect(await session(env).start()).toEqual({ state: "open", path: env, from: "env" });
    expect(await remembered()).toBe(saved);
  });

  it("makes calls wait until the start has finished", async () => {
    const folder = await makeVault("v");
    await new AppSettingsStore(settingsFile, log).update({ vault: folder });
    const s = session();
    void s.start();
    expect(await s.status()).toMatchObject({ state: "open" });
  });
});

describe("VaultSession.open", () => {
  it("does nothing when the dialog is cancelled", async () => {
    const s = session();
    await s.start();
    answers = [undefined];
    expect(await s.open("Open")).toEqual({ outcome: "cancelled" });
    expect(statuses).toEqual([]);
  });

  it("opens and remembers the chosen vault, then switches and closes the old one", async () => {
    const one = await makeVault("one");
    const two = await makeVault("two");
    const s = session();
    await s.start();
    answers = [one, two];
    const first = await s.open("Open");
    expect(apiCalls["vault.open"].output.safeParse(first).success).toBe(true);
    expect(first).toEqual({
      outcome: "opened",
      status: { state: "open", path: one, from: "settings" },
    });
    expect(await remembered()).toBe(one);
    await s.open("Open");
    expect(opened.map((v) => [v.folder, v.closed])).toEqual([
      [one, true],
      [two, false],
    ]);
    expect(await remembered()).toBe(two);
    expect(statuses.map((st) => (st.state === "open" ? st.path : st.state))).toEqual([one, two]);
  });

  it("does not open the same vault twice", async () => {
    const one = await makeVault("one");
    const s = session();
    answers = [one, one];
    await s.open("Open");
    await s.open("Open");
    expect(opened).toHaveLength(1);
  });

  it("reports a folder that is not a vault, saying whether it is empty", async () => {
    const empty = join(tmp, "empty");
    const full = join(tmp, "full");
    await mkdir(empty);
    await writeFile(join(empty, ".DS_Store"), "");
    await mkdir(full);
    await writeFile(join(full, "notes.txt"), "mine");
    const s = session();
    answers = [empty, full];
    expect(await s.open("Open")).toEqual({ outcome: "not-a-vault", path: empty, empty: true });
    expect(await s.open("Open")).toEqual({ outcome: "not-a-vault", path: full, empty: false });
    expect(await readdir(full)).toEqual(["notes.txt"]);
    expect(await s.status()).toEqual({ state: "none" });
  });

  it("keeps the open vault when the chosen one cannot be opened", async () => {
    const good = await makeVault("good");
    const bad = await makeVault("bad", "broken: [");
    const s = session();
    answers = [good, bad];
    await s.open("Open");
    await expect(s.open("Open")).rejects.toMatchObject({ code: "VAULT_FILE_INVALID" });
    expect(await s.status()).toMatchObject({ state: "open", path: good });
    expect(opened[0]?.closed).toBe(false);
    expect(await remembered()).toBe(good);
  });
});

describe("VaultSession.create", () => {
  it("makes a vault in an empty folder, opens it and remembers it", async () => {
    const folder = join(tmp, "new");
    await mkdir(folder);
    const s = session();
    answers = [folder];
    const result = await s.create("pick", "Create");
    expect(apiCalls["vault.create"].output.safeParse(result).success).toBe(true);
    expect(result).toMatchObject({ outcome: "opened", status: { state: "open", path: folder } });
    expect((await readdir(folder)).sort()).toEqual([
      ".ngz",
      "entries",
      "ngz.yaml",
      "projects",
      "types.yaml",
    ]);
    expect(await remembered()).toBe(folder);
  });

  it("refuses a folder with files in it, writing nothing", async () => {
    const folder = join(tmp, "full");
    await mkdir(folder);
    await writeFile(join(folder, "notes.txt"), "mine");
    answers = [folder];
    await expect(session().create("pick", "Create")).rejects.toMatchObject({
      code: "VAULT_FOLDER_NOT_EMPTY",
    });
    expect(await readdir(folder)).toEqual(["notes.txt"]);
  });

  it("refuses a folder that is already a vault", async () => {
    answers = [await makeVault("v")];
    await expect(session().create("pick", "Create")).rejects.toMatchObject({
      code: "VAULT_FILE_EXISTS",
    });
  });

  it("uses the folder from the last dialog, after open said it is not a vault", async () => {
    const folder = join(tmp, "empty");
    await mkdir(folder);
    const s = session();
    await expect(s.create("last-picked", "Create")).rejects.toMatchObject({
      code: "API_INPUT_INVALID",
    });
    answers = [folder];
    expect(await s.open("Open")).toMatchObject({ outcome: "not-a-vault", empty: true });
    expect(await s.create("last-picked", "Create")).toMatchObject({ outcome: "opened" });
  });

  it("does nothing when the dialog is cancelled", async () => {
    answers = [undefined];
    expect(await session().create("pick", "Create")).toEqual({ outcome: "cancelled" });
  });

  it("creates a vault the real service opens and saves into", async () => {
    const folder = join(tmp, "real");
    const s = new VaultSession<VaultService>({
      settings: new AppSettingsStore(settingsFile, log),
      envVault: undefined,
      pickFolder: async () => folder,
      openVault: (vault) => VaultService.open({ vault, settleMs: 30, onChanged: () => {}, log }),
      onStatus: () => {},
      log,
    });
    try {
      await s.create("pick", "Create");
      const svc = await s.vault();
      await svc.addProject({ slug: "demo", name: "Demo" });
      const saved = await svc.capture("#demo !d launch moves to March");
      expect(saved.entry).toMatchObject({ project: "demo", type: "decision" });
    } finally {
      await s.close();
    }
  });
});
