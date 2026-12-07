// Renaming a project's slug: the file, every entry, a backup list, the old file in the trash;
// nothing changed when it cannot finish cleanly, and a second run finishes an interrupted one.
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { NgzError } from "@ngz/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { renameProject } from "./project-rename.js";
import { readEntry, readProject } from "./read.js";
import { scanVault } from "./scan.js";
import { copyProjectAs, updateEntry } from "./write.js";

const EXAMPLE = resolve(import.meta.dirname, "../../../examples/vault");
const NOW = new Date("2026-12-03T07:14:30Z");
const BLOCKER = "entries/2026/12/2026-12-02T1420_blocker_01JE8ZK3QF.md";

let tmp: string;
let vault: string;

beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), "ngz-rename-"));
  vault = join(tmp, "vault");
  await cp(EXAMPLE, vault, { recursive: true });
});

afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

const read = (rel: string) => readFile(join(vault, rel), "utf8");

/** Every file outside .ngz/, with its text. */
async function snapshot(): Promise<Record<string, string>> {
  const found = await readdir(vault, { recursive: true, withFileTypes: true });
  const out: Record<string, string> = {};
  for (const e of found) {
    if (!e.isFile()) continue;
    const rel = relative(vault, join(e.parentPath, e.name)).replaceAll("\\", "/");
    if (!rel.startsWith(".ngz/")) out[rel] = await read(rel);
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

describe("renameProject", () => {
  it("renames the file and every entry, keeps the rest of each file, and trashes the old file", async () => {
    const before = await snapshot();
    const result = await renameProject(vault, "atlas", "orion", NOW);

    expect(result.project).toBe("projects/orion.md");
    expect(result.trashed).toBe(".trash/projects/atlas.md");
    expect(result.entries).toHaveLength(6);
    expect(result.aliasAdded).toBe(false); // atlas is already one of its aliases

    const after = await snapshot();
    expect(after["projects/atlas.md"]).toBeUndefined();
    expect(after[".trash/projects/atlas.md"]).toBe(before["projects/atlas.md"]);
    expect(after["projects/orion.md"]).toBe(
      (before["projects/atlas.md"] as string).replace("slug: atlas", "slug: orion"),
    );
    for (const path of result.entries) {
      expect(after[path]).toBe(
        (before[path] as string).replace("project: atlas", "project: orion"),
      );
    }
    const untouched = Object.keys(before).filter(
      (p) => p !== "projects/atlas.md" && !result.entries.includes(p),
    );
    for (const path of untouched) expect(after[path]).toBe(before[path]);

    expect((await scanVault(vault)).problems).toEqual([]);
  });

  it("writes a backup list of what it changes", async () => {
    const result = await renameProject(vault, "atlas", "orion", NOW);
    expect(result.backup).toBe(".ngz/renames/20261203T071430_atlas_orion.json");
    expect(JSON.parse(await read(result.backup))).toEqual({
      from: "atlas",
      to: "orion",
      started: "2026-12-03T07:14:30.000Z",
      project: "projects/atlas.md",
      entries: result.entries,
      related: [],
    });
    // A second rename in the same second gets its own list.
    const back = await renameProject(vault, "orion", "atlas", NOW);
    expect(back.backup).toBe(".ngz/renames/20261203T071430_orion_atlas.json");
  });

  it("adds the old slug as an alias, keeping unknown keys, comments and order", async () => {
    await writeFile(
      join(vault, "projects/kite.md"),
      "---\nv: 1\nslug: kite # short\nx-colour: blue\nname: طائرة ورقية\n---\nA kite.\n",
    );
    const result = await renameProject(vault, "kite", "sky-kite", NOW);
    expect(result.aliasAdded).toBe(true);
    expect(result.entries).toEqual([]);
    expect(await read("projects/sky-kite.md")).toBe(
      "---\nv: 1\nslug: sky-kite # short\nx-colour: blue\nname: طائرة ورقية\naliases: [kite]\n---\nA kite.\n",
    );
    const project = await readProject(vault, "projects/sky-kite.md");
    expect(project.ok && project.file.data.aliases).toEqual(["kite"]);
  });

  it("refuses a taken slug, an unknown project and a bad slug, changing nothing", async () => {
    const before = await snapshot();
    expect(await codeOf(renameProject(vault, "atlas", "harbor", NOW))).toBe("VAULT_FILE_EXISTS");
    expect(await codeOf(renameProject(vault, "nope", "orion", NOW))).toBe("VAULT_FILE_NOT_FOUND");
    expect(await codeOf(renameProject(vault, "../x", "orion", NOW))).toBe("VAULT_FILE_NOT_FOUND");
    expect(await codeOf(renameProject(vault, "atlas", "Orion", NOW))).toBe("VAULT_DATA_INVALID");
    expect(await codeOf(renameProject(vault, "atlas", "atlas", NOW))).toBe("VAULT_DATA_INVALID");
    expect(await snapshot()).toEqual(before);
  });

  it("refuses, changing nothing, when an entry that may name the project does not parse", async () => {
    const broken = "entries/2026/12/2026-12-03T0900_note_01JEBROKEN.md";
    await writeFile(join(vault, broken), "---\nv: 1\nproject: 'atlas'\ntype: [oops\n---\nhi\n");
    const before = await snapshot();
    const error = await renameProject(vault, "atlas", "orion", NOW).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NgzError);
    expect((error as NgzError).code).toBe("VAULT_FILE_INVALID");
    expect((error as NgzError).message).toContain(broken);
    expect(await snapshot()).toEqual(before);

    // A broken file that names another project does not stop it.
    await writeFile(join(vault, broken), "---\nv: 1\nproject: harbor\ntype: [oops\n---\nhi\n");
    await expect(renameProject(vault, "atlas", "orion", NOW)).resolves.toBeDefined();
  });

  it("finishes a rename that stopped part way when run again", async () => {
    // As if a first run copied the project file and changed one entry, then stopped.
    const project = await readProject(vault, "projects/atlas.md");
    const entry = await readEntry(vault, BLOCKER);
    if (!project.ok || !entry.ok) throw new Error("example vault did not read");
    await copyProjectAs(vault, project.file, "orion");
    await updateEntry(vault, entry.file, { set: { project: "orion" } });

    const result = await renameProject(vault, "atlas", "orion", NOW);
    expect(result.entries).toHaveLength(5);
    expect(result.entries).not.toContain(BLOCKER);
    const scan = await scanVault(vault);
    expect(scan.problems).toEqual([]);
    expect(scan.entries.filter((e) => e.data.project === "orion")).toHaveLength(6);
    expect(scan.projects.map((p) => p.path)).toEqual(["projects/harbor.md", "projects/orion.md"]);
  });

  it("renames the slug in other projects' related lists, keeping the rest of each file", async () => {
    // The example's atlas lists harbor; kite lists harbor twice over, once as the new slug.
    await writeFile(
      join(vault, "projects/kite.md"),
      "---\nv: 2\nslug: kite\nname: Kite\nrelated: [port, atlas] # links\nx: 1\n---\nKite.\n",
    );
    await writeFile(
      join(vault, "projects/port.md"),
      "---\nv: 2\nslug: port\nname: Port\nrelated: [harbor, atlas]\n---\n",
    );
    const result = await renameProject(vault, "harbor", "port-api", NOW);
    expect(result.related).toEqual(["projects/atlas.md", "projects/port.md"]);
    expect(await read("projects/atlas.md")).toContain("related: [port-api]\n---\n");
    expect(await read("projects/port.md")).toBe(
      "---\nv: 2\nslug: port\nname: Port\nrelated: [port-api, atlas]\n---\n",
    );
    expect(await read("projects/kite.md")).toBe(
      "---\nv: 2\nslug: kite\nname: Kite\nrelated: [port, atlas] # links\nx: 1\n---\nKite.\n",
    );
    expect(JSON.parse(await read(result.backup)).related).toEqual(result.related);
    expect((await scanVault(vault)).problems).toEqual([]);
  });

  it("lists the new slug once when a related list already had it", async () => {
    await writeFile(
      join(vault, "projects/kite.md"),
      "---\nv: 2\nslug: kite\nname: Kite\nrelated: [orion, atlas, harbor]\n---\n",
    );
    await renameProject(vault, "atlas", "orion", NOW);
    const kite = await readProject(vault, "projects/kite.md");
    expect(kite.ok && kite.file.data.related).toEqual(["orion", "harbor"]);
  });

  it("refuses, changing nothing, when a project file that may list it does not parse", async () => {
    await writeFile(
      join(vault, "projects/kite.md"),
      "---\nv: 2\nslug: kite\nname: [Kite\nrelated: [harbor]\n---\n",
    );
    const before = await snapshot();
    const error = await renameProject(vault, "harbor", "port", NOW).catch((e: unknown) => e);
    expect((error as NgzError).code).toBe("VAULT_FILE_INVALID");
    expect((error as NgzError).message).toContain("projects/kite.md");
    expect(await snapshot()).toEqual(before);
    // One that only mentions another slug does not stop it.
    await writeFile(
      join(vault, "projects/kite.md"),
      "---\nv: 2\nslug: kite\nname: [Kite\nrelated: [harbors]\n---\n",
    );
    await expect(renameProject(vault, "harbor", "port", NOW)).resolves.toBeDefined();
  });

  it("refuses to finish when the new file was changed in between", async () => {
    const project = await readProject(vault, "projects/atlas.md");
    if (!project.ok) throw new Error("example vault did not read");
    await copyProjectAs(vault, project.file, "orion");
    await writeFile(join(vault, "projects/orion.md"), `${await read("projects/orion.md")}More.\n`);
    expect(await codeOf(renameProject(vault, "atlas", "orion", NOW))).toBe("VAULT_FILE_EXISTS");
    expect(await read(BLOCKER)).toContain("project: atlas");
  });
});
