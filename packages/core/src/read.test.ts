// Reads a temp copy of examples/vault, then breaks files one way at a time.
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readEntry, readPeople, readProject, readTypes, readVaultConfig } from "./read.js";

const example = join(dirname(fileURLToPath(import.meta.url)), "../../../examples/vault");
const blockerPath = "entries/2026/12/2026-12-02T1420_blocker_01JE8ZK3QF.md";

let vault: string;

beforeEach(async () => {
  vault = await mkdtemp(join(tmpdir(), "ngz-read-"));
  await cp(example, vault, { recursive: true });
});

afterEach(async () => {
  await rm(vault, { recursive: true, force: true });
});

async function write(rel: string, text: string): Promise<void> {
  await writeFile(join(vault, rel), text, "utf8");
}

async function entryPaths(): Promise<string[]> {
  const found = await readdir(join(vault, "entries"), { recursive: true, withFileTypes: true });
  return found
    .filter((e) => e.isFile() && e.name.endsWith(".md"))
    .map((e) => relative(vault, join(e.parentPath, e.name)).replaceAll("\\", "/"))
    .sort();
}

describe("reading the example vault", () => {
  it("reads every entry", async () => {
    const paths = await entryPaths();
    expect(paths.length).toBeGreaterThanOrEqual(8);
    for (const path of paths) {
      const result = await readEntry(vault, path);
      expect(result.ok ? undefined : result.problem).toBeUndefined();
    }
  });

  it("returns the entry's data, body, path and a content hash", async () => {
    const result = await readEntry(vault, blockerPath);
    if (!result.ok) throw new Error(result.problem.message);
    expect(result.file.path).toBe(blockerPath);
    expect(result.file.data).toMatchObject({
      id: "01JE8ZK3QF7Y2M4N6P8R0T2V4W",
      type: "blocker",
      project: "atlas",
      occurred: "2026-12-02T14:20:00+03:00",
      people: ["sara"],
    });
    expect(result.file.body).toMatch(/^Payment provider wants/);
    expect(result.file.hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("reads projects, types, people and the vault config", async () => {
    const project = await readProject(vault, "projects/atlas.md");
    expect(project.ok && project.file.data).toMatchObject({
      v: 2,
      slug: "atlas",
      importance: "high",
      related: ["harbor"],
    });
    const types = await readTypes(vault);
    expect(types.ok && types.file.data.some((t) => t.key === "blocker")).toBe(true);
    const people = await readPeople(vault);
    expect(people.ok && people.file.data.some((p) => p.handle === "sara")).toBe(true);
    const config = await readVaultConfig(vault);
    expect(config.ok && config.file.data.format).toBe(2);
  });
});

describe("tolerant reading (§2)", () => {
  it("reads a file saved with CRLF line endings and a BOM", async () => {
    const original = await readFile(join(vault, blockerPath), "utf8");
    await write(blockerPath, `﻿${original.replaceAll("\n", "\r\n")}`);
    const result = await readEntry(vault, blockerPath);
    expect(result.ok && result.file.data.type).toBe("blocker");
    expect(result.ok && result.file.body.includes("\r")).toBe(false);
  });

  it("keeps unknown keys, at the top level and nested", async () => {
    const original = await readFile(join(vault, blockerPath), "utf8");
    await write(
      blockerPath,
      original.replace("source: typed", "source: typed\nobsidian_color: red\naliases_x: [a]"),
    );
    const result = await readEntry(vault, blockerPath);
    expect(result.ok && result.file.data).toMatchObject({
      obsidian_color: "red",
      aliases_x: ["a"],
    });
  });

  it("keeps timestamps and dates as the strings written", async () => {
    const original = await readFile(join(vault, blockerPath), "utf8");
    await write(
      blockerPath,
      original.replace("source: typed", "source: typed\nedited: 2026-12-03T09:00:00Z"),
    );
    const result = await readEntry(vault, blockerPath);
    expect(result.ok && result.file.data.edited).toBe("2026-12-03T09:00:00Z");
  });

  it("treats a missing or empty people.yaml as no people", async () => {
    await write("people.yaml", "\n");
    const empty = await readPeople(vault);
    expect(empty.ok && empty.file.data).toEqual([]);
    await rm(join(vault, "people.yaml"));
    const missing = await readPeople(vault);
    expect(missing.ok && missing.file).toEqual({ path: "people.yaml", data: [], hash: null });
  });
});

describe("problems instead of data (§10)", () => {
  it.each([
    ["no frontmatter", "Just a note\n", "FRONTMATTER_MISSING"],
    ["unclosed frontmatter", "---\nv: 1\nbody\n", "FRONTMATTER_MISSING"],
    ["broken YAML", "---\nv: 1\npeople: [sara\n---\n", "YAML_INVALID"],
    ["a duplicate key", "---\nv: 1\nv: 1\n---\n", "YAML_INVALID"],
    ["frontmatter that is a list", "---\n- a\n---\n", "SCHEMA_INVALID"],
    ["a newer file version", "---\nv: 2\nanything: new\n---\n", "VERSION_TOO_NEW"],
  ])("an entry with %s", async (_label, text, code) => {
    await write(blockerPath, text);
    const result = await readEntry(vault, blockerPath);
    expect(result.ok ? undefined : result.problem).toMatchObject({ path: blockerPath, code });
  });

  it("says which keys break the format", async () => {
    const original = await readFile(join(vault, blockerPath), "utf8");
    await write(blockerPath, original.replace("people: [sara]", "people: [Sara]"));
    const result = await readEntry(vault, blockerPath);
    expect(result.ok ? undefined : result.problem).toMatchObject({
      code: "SCHEMA_INVALID",
      message: expect.stringContaining("people.0:"),
    });
  });

  it("reports a missing entry file and a missing types.yaml", async () => {
    const entry = await readEntry(vault, "entries/2026/12/nope.md");
    expect(entry.ok ? undefined : entry.problem.code).toBe("FILE_MISSING");
    await rm(join(vault, "types.yaml"));
    const types = await readTypes(vault);
    expect(types.ok ? undefined : types.problem).toMatchObject({
      path: "types.yaml",
      code: "FILE_MISSING",
    });
  });

  it("reports a vault newer than this build", async () => {
    await write("ngz.yaml", "format: 3\n");
    const result = await readVaultConfig(vault);
    expect(result.ok ? undefined : result.problem).toMatchObject({
      code: "VERSION_TOO_NEW",
      message: "format: 3 is newer than this version of NGZ understands (2)",
    });
  });

  it("reads a format 1 vault as it is", async () => {
    await write("ngz.yaml", "format: 1\n");
    const result = await readVaultConfig(vault);
    expect(result.ok && result.file.data).toEqual({ format: 1 });
  });

  it("reads project files at v: 1 and v: 2, and reports v: 3 as too new", async () => {
    const at = (v: number) => `---\nv: ${v}\nslug: atlas\nname: Atlas\nimportance: low\n---\n`;
    for (const v of [1, 2]) {
      await write("projects/atlas.md", at(v));
      const result = await readProject(vault, "projects/atlas.md");
      expect(result.ok && result.file.data).toEqual({
        v,
        slug: "atlas",
        name: "Atlas",
        importance: "low",
      });
    }
    await write("projects/atlas.md", at(3));
    const result = await readProject(vault, "projects/atlas.md");
    expect(result.ok ? undefined : result.problem.code).toBe("VERSION_TOO_NEW");
  });

  it("keeps entries at v: 1: an entry at v: 2 is from a newer NGZ", async () => {
    await write(blockerPath, "---\nv: 2\nanything: new\n---\n");
    const result = await readEntry(vault, blockerPath);
    expect(result.ok ? undefined : result.problem.message).toBe(
      "v: 2 is newer than this version of NGZ understands (1)",
    );
  });

  it("reports broken people.yaml and types.yaml", async () => {
    await write("people.yaml", "- {handle: sara, name: A}\n- {handle: sara, name: B}\n");
    const people = await readPeople(vault);
    expect(people.ok ? undefined : people.problem.code).toBe("SCHEMA_INVALID");
    await write("types.yaml", "- {key: x\n");
    const types = await readTypes(vault);
    expect(types.ok ? undefined : types.problem.code).toBe("YAML_INVALID");
  });
});

describe("errors", () => {
  it("throws VAULT_NOT_FOUND for a folder without ngz.yaml", async () => {
    await rm(join(vault, "ngz.yaml"));
    await expect(readVaultConfig(vault)).rejects.toMatchObject({ code: "VAULT_NOT_FOUND" });
  });

  it("throws VAULT_PATH_OUTSIDE for a path leaving the vault", async () => {
    await expect(readEntry(vault, "../elsewhere.md")).rejects.toMatchObject({
      code: "VAULT_PATH_OUTSIDE",
    });
  });

  it("throws VAULT_READ_FAILED when the path cannot be read as a file", async () => {
    await expect(readEntry(vault, "entries")).rejects.toMatchObject({
      code: "VAULT_READ_FAILED",
    });
  });
});
