// Upgrading a vault from format 1 to 2: copies first, only version numbers change, a broken
// project file is left alone, and a run that stopped part way is finished by a second one.
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { NgzError } from "@ngz/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { migrateVault, planMigration } from "./migrate.js";
import { readProject } from "./read.js";
import { scanVault } from "./scan.js";
import { updateProject } from "./write.js";

const EXAMPLE = resolve(import.meta.dirname, "../../../examples/vault");
const NOW = new Date("2026-12-07T09:15:00Z");
const BACKUP = ".ngz/backup/20261207T091500_format-2";

/** ngz.yaml as a person might have written it: comments, odd spacing, an unknown key. */
const CONFIG_1 =
  "# my vault\nformat:   1   # do not touch\nlocale:\n  date_order: MDY\nsync: syncthing\n";
const ATLAS_1 =
  "---\nv: 1 # first\nslug: atlas\nx-colour: teal\nname: Atlas checkout redesign\naliases: [atlas, الدفع الجديد]\n---\nBody stays.\n";
const HARBOR_1 = "---\nv: 1\nslug: harbor\nname: Harbor\n---\n";

let tmp: string;
let vault: string;

/** The example vault taken back to format 1, as an older NGZ left it. */
beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), "ngz-migrate-"));
  vault = join(tmp, "vault");
  await cp(EXAMPLE, vault, { recursive: true });
  await writeFile(join(vault, "ngz.yaml"), CONFIG_1);
  await writeFile(join(vault, "projects/atlas.md"), ATLAS_1);
  await writeFile(join(vault, "projects/harbor.md"), HARBOR_1);
});

afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

const read = (rel: string) => readFile(join(vault, rel), "utf8");

/** Every file, .ngz/ included, with its text. */
async function snapshot(): Promise<Record<string, string>> {
  const found = await readdir(vault, { recursive: true, withFileTypes: true });
  const out: Record<string, string> = {};
  for (const e of found) {
    if (!e.isFile()) continue;
    const rel = relative(vault, join(e.parentPath, e.name)).replaceAll("\\", "/");
    out[rel] = await read(rel);
  }
  return out;
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof NgzError) return error.code;
    throw error;
  }
  throw new Error("expected an NgzError");
}

describe("planMigration", () => {
  it("lists what would change, writing nothing", async () => {
    const before = await snapshot();
    expect(await planMigration(vault)).toEqual({
      from: 1,
      to: 2,
      projects: ["projects/atlas.md", "projects/harbor.md"],
      skipped: [],
      needed: true,
    });
    expect(await snapshot()).toEqual(before);
  });
});

describe("migrateVault", () => {
  it("changes only the version numbers, keeping comments, spacing, unknown keys and bodies", async () => {
    const before = await snapshot();
    const result = await migrateVault(vault, NOW);
    expect(result).toMatchObject({ from: 1, to: 2, needed: true, backup: BACKUP });

    const after = await snapshot();
    expect(after["ngz.yaml"]).toBe(CONFIG_1.replace("format:   1", "format:   2"));
    expect(after["projects/atlas.md"]).toBe(ATLAS_1.replace("v: 1 #", "v: 2 #"));
    expect(after["projects/harbor.md"]).toBe(HARBOR_1.replace("v: 1", "v: 2"));
    const changed = new Set(["ngz.yaml", "projects/atlas.md", "projects/harbor.md"]);
    for (const [path, text] of Object.entries(before)) {
      if (!changed.has(path)) expect(after[path]).toBe(text);
    }
    expect((await scanVault(vault)).problems).toEqual([]);
  });

  it("copies every file it changes to .ngz/backup/ first, byte for byte", async () => {
    await migrateVault(vault, NOW);
    expect(await read(`${BACKUP}/ngz.yaml`)).toBe(CONFIG_1);
    expect(await read(`${BACKUP}/projects/atlas.md`)).toBe(ATLAS_1);
    expect(await read(`${BACKUP}/projects/harbor.md`)).toBe(HARBOR_1);
  });

  it("keeps a byte order mark and Windows line endings in ngz.yaml", async () => {
    const crlf = `﻿${CONFIG_1.replaceAll("\n", "\r\n")}`;
    await writeFile(join(vault, "ngz.yaml"), crlf);
    await migrateVault(vault, NOW);
    expect(await read("ngz.yaml")).toBe(crlf.replace("format:   1", "format:   2"));
  });

  it("does nothing to a vault that is already format 2", async () => {
    await migrateVault(vault, NOW);
    const before = await snapshot();
    const again = await migrateVault(vault, new Date("2026-12-08T00:00:00Z"));
    expect(again).toMatchObject({ from: 2, projects: [], needed: false, backup: null });
    expect(await snapshot()).toEqual(before);
  });

  it("leaves a project file that does not parse as it is, and lists it", async () => {
    const broken = "---\nv: 1\nslug: kite\nname: [Kite\n---\n";
    await writeFile(join(vault, "projects/kite.md"), broken);
    const result = await migrateVault(vault, NOW);
    expect(result.projects).toEqual(["projects/atlas.md", "projects/harbor.md"]);
    expect(result.skipped).toEqual([expect.objectContaining({ path: "projects/kite.md" })]);
    expect(await read("projects/kite.md")).toBe(broken);
    expect(await read("ngz.yaml")).toContain("format:   2");
  });

  it("finishes when run again after stopping before ngz.yaml was changed", async () => {
    // As if a first run upgraded the project files, then stopped.
    for (const path of ["projects/atlas.md", "projects/harbor.md"]) {
      const project = await readProject(vault, path);
      if (!project.ok) throw new Error("did not read");
      await updateProject(vault, project.file, { set: { v: 2 } });
    }
    const result = await migrateVault(vault, NOW);
    expect(result).toMatchObject({ from: 1, projects: [], needed: true });
    expect(await read("ngz.yaml")).toContain("format:   2");
    expect(await read(`${BACKUP}/ngz.yaml`)).toBe(CONFIG_1);
  });

  it("upgrades a project file still at v: 1 in a format 2 vault", async () => {
    await writeFile(join(vault, "ngz.yaml"), "format: 2\n");
    const result = await migrateVault(vault, NOW);
    expect(result).toMatchObject({
      from: 2,
      projects: ["projects/atlas.md", "projects/harbor.md"],
    });
    expect(await read("ngz.yaml")).toBe("format: 2\n");
    expect(await read("projects/harbor.md")).toBe(HARBOR_1.replace("v: 1", "v: 2"));
    // ngz.yaml is not changed, so it is not copied.
    expect(Object.keys(await snapshot()).filter((p) => p.startsWith(BACKUP))).toEqual([
      `${BACKUP}/projects/atlas.md`,
      `${BACKUP}/projects/harbor.md`,
    ]);
  });

  it.each([
    ["broken", "format: [1\n"],
    ["too new", "format: 3\n"],
  ])("refuses an ngz.yaml that is %s, changing nothing", async (_label, text) => {
    await writeFile(join(vault, "ngz.yaml"), text);
    const before = await snapshot();
    expect(await codeOf(migrateVault(vault, NOW))).toBe("VAULT_FILE_INVALID");
    expect(await codeOf(planMigration(vault))).toBe("VAULT_FILE_INVALID");
    expect(await snapshot()).toEqual(before);
  });

  it("uses a fresh backup folder for a second upgrade in the same second", async () => {
    await migrateVault(vault, NOW);
    await writeFile(join(vault, "projects/kite.md"), "---\nv: 1\nslug: kite\nname: Kite\n---\n");
    const again = await migrateVault(vault, NOW);
    expect(again.backup).toBe(`${BACKUP}~2`);
    expect(await read(`${BACKUP}~2/projects/kite.md`)).toContain("v: 1");
  });
});
