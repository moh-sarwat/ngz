// Creates and edits files in a temp copy of examples/vault.
import { cp, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { EntryFrontmatter, NgzErrorCode, ProjectFrontmatter } from "@ngz/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { hashBytes } from "./file-io.js";
import { readEntry, readProject } from "./read.js";
import { createEntry, createProject, entryPath, updateEntry, updateProject } from "./write.js";

const example = join(dirname(fileURLToPath(import.meta.url)), "../../../examples/vault");
const blockerPath = "entries/2026/12/2026-12-02T1420_blocker_01JE8ZK3QF.md";

let vault: string;

beforeEach(async () => {
  vault = await mkdtemp(join(tmpdir(), "ngz-write-"));
  await cp(example, vault, { recursive: true });
});

afterEach(async () => {
  await rm(vault, { recursive: true, force: true });
});

const text = (rel: string) => readFile(join(vault, rel), "utf8");
const put = (rel: string, content: string) => writeFile(join(vault, rel), content, "utf8");

async function rejectsWith(promise: Promise<unknown>, code: NgzErrorCode): Promise<void> {
  await expect(promise).rejects.toMatchObject({ name: "NgzError", code });
}

async function read(rel: string) {
  const result = await readEntry(vault, rel);
  if (!result.ok) throw new Error(result.problem.message);
  return result.file;
}

const newEntry: EntryFrontmatter = {
  v: 1,
  id: "01JEB0000000000000000000AA",
  type: "decision",
  project: "atlas",
  occurred: "2026-12-03T09:05:00+03:00",
  created: "2026-12-03T09:06:12+03:00",
  people: ["sara", "omar"],
  tags: [],
  source: "cli",
  parse: { by: "tokens", reviewed: true },
};

describe("entryPath", () => {
  it("matches the example vault's file names", () => {
    expect(
      entryPath({
        id: "01JE8ZK3QF7Y2M4N6P8R0T2V4W",
        type: "blocker",
        occurred: "2026-12-02T14:20:00+03:00",
      }),
    ).toBe(blockerPath);
  });

  it("uses the clock time written in occurred, not this machine's zone", () => {
    const id = "01JEB0000000000000000000AA";
    expect(entryPath({ id, type: "note", occurred: "2026-01-31T23:59:00-08:00" })).toBe(
      "entries/2026/01/2026-01-31T2359_note_01JEB00000.md",
    );
    expect(entryPath({ id, type: "note", occurred: "2026-07-01T00:00Z" })).toBe(
      "entries/2026/07/2026-07-01T0000_note_01JEB00000.md",
    );
  });
});

describe("createEntry", () => {
  it("writes LF, no BOM, known keys in table order, flow lists, no empty keys", async () => {
    const saved = await createEntry(vault, newEntry, "Go with the hosted fields.\nسارة موافقة.\n");
    expect(saved.path).toBe("entries/2026/12/2026-12-03T0905_decision_01JEB00000.md");
    expect(await text(saved.path)).toBe(
      [
        "---",
        "v: 1",
        "id: 01JEB0000000000000000000AA",
        "type: decision",
        "project: atlas",
        "occurred: 2026-12-03T09:05:00+03:00",
        "created: 2026-12-03T09:06:12+03:00",
        "people: [sara, omar]",
        "source: cli",
        "parse: {by: tokens, reviewed: true}",
        "---",
        "Go with the hosted fields.",
        "سارة موافقة.",
        "",
      ].join("\n"),
    );
  });

  it("reads back as the same data, body and hash", async () => {
    const saved = await createEntry(vault, { ...newEntry, x_custom: "kept" }, "Body\r\n");
    const back = await read(saved.path);
    expect(back).toEqual(saved);
    expect(back.data).toMatchObject({ x_custom: "kept" });
    expect(back.body).toBe("Body\n");
  });

  it("never replaces an existing file", async () => {
    const saved = await createEntry(vault, newEntry, "first");
    await rejectsWith(createEntry(vault, newEntry, "second"), "VAULT_FILE_EXISTS");
    expect((await read(saved.path)).body).toBe("first");
  });

  it("refuses data that breaks the format and writes nothing", async () => {
    await rejectsWith(
      createEntry(vault, { ...newEntry, status: "blocked" }, ""),
      "VAULT_DATA_INVALID",
    );
    await rejectsWith(createEntry(vault, { ...newEntry, type: "../x" }, ""), "VAULT_DATA_INVALID");
    await expect(
      stat(join(vault, "entries/2026/12/2026-12-03T0905_decision_01JEB00000.md")),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("leaves no temp files behind", async () => {
    await createEntry(vault, newEntry, "");
    expect(await readdir(join(vault, ".ngz/tmp"))).toEqual([]);
  });
});

describe("updateEntry", () => {
  it("keeps unknown keys, key order and comments; appends new keys in table order", async () => {
    await put(
      blockerPath,
      [
        "---",
        "v: 1",
        "id: 01JE8ZK3QF7Y2M4N6P8R0T2V4W",
        "x_first: 1 # mine",
        "type: blocker",
        "project: atlas # was harbor",
        "occurred: 2026-12-02T14:20:00+03:00",
        "created: 2026-12-02T14:21:07+03:00",
        "people:",
        "  - sara",
        "source: typed",
        "x_last: [a, b]",
        "---",
        "Old body.",
      ].join("\n"),
    );
    const before = await read(blockerPath);
    const saved = await updateEntry(vault, before, {
      set: {
        tags: ["payments"],
        edited: "2026-12-03T10:00:00+03:00",
        project: "harbor",
        people: ["sara", "omar"],
      },
      body: "New body.",
    });
    expect(await text(blockerPath)).toBe(
      [
        "---",
        "v: 1",
        "id: 01JE8ZK3QF7Y2M4N6P8R0T2V4W",
        "x_first: 1 # mine",
        "type: blocker",
        "project: harbor # was harbor",
        "occurred: 2026-12-02T14:20:00+03:00",
        "created: 2026-12-02T14:21:07+03:00",
        "people:",
        "  - sara",
        "  - omar",
        "source: typed",
        "x_last: [a, b]",
        "edited: 2026-12-03T10:00:00+03:00",
        "tags: [payments]",
        "---",
        "New body.",
      ].join("\n"),
    );
    expect(await read(blockerPath)).toEqual(saved);
  });

  it("removes a key set to null or an empty list", async () => {
    const before = await read(blockerPath);
    const saved = await updateEntry(vault, before, { set: { project: null, people: [] } });
    expect(saved.data.project).toBeUndefined();
    expect(await text(blockerPath)).not.toMatch(/^(project|people):/m);
  });

  it("refuses if the file changed on disk since it was read, and keeps that edit", async () => {
    const before = await read(blockerPath);
    const theirs = (await text(blockerPath)).replace("Payment provider", "Edited elsewhere:");
    await put(blockerPath, theirs);
    await rejectsWith(updateEntry(vault, before, { body: "mine" }), "VAULT_FILE_CHANGED");
    expect(await text(blockerPath)).toBe(theirs);
  });

  it("refuses if the file was deleted since it was read", async () => {
    const before = await read(blockerPath);
    await rm(join(vault, blockerPath));
    await rejectsWith(updateEntry(vault, before, { body: "mine" }), "VAULT_FILE_CHANGED");
  });

  it("never rewrites a file that does not parse", async () => {
    const broken = "---\nv: 1\nid: [unclosed\n---\nbody";
    await put(blockerPath, broken);
    const stamp = { path: blockerPath, hash: hashBytes(Buffer.from(broken, "utf8")) };
    await rejectsWith(updateEntry(vault, stamp, { body: "x" }), "VAULT_FILE_INVALID");
    expect(await text(blockerPath)).toBe(broken);
  });

  it("refuses edits that break the format or change the id, writing nothing", async () => {
    const before = await read(blockerPath);
    const original = await text(blockerPath);
    await rejectsWith(
      updateEntry(vault, before, { set: { status: "blocked" } }),
      "VAULT_DATA_INVALID",
    );
    await rejectsWith(
      updateEntry(vault, before, { set: { id: "01JEB0000000000000000000AA" } }),
      "VAULT_DATA_INVALID",
    );
    expect(await text(blockerPath)).toBe(original);
  });

  it("does not touch the file when nothing changes, even a CRLF file", async () => {
    const crlf = (await text(blockerPath)).replaceAll("\n", "\r\n");
    await put(blockerPath, crlf);
    const before = await read(blockerPath);
    const saved = await updateEntry(vault, before, { set: { project: "atlas" } });
    expect(saved.hash).toBe(before.hash);
    expect(await text(blockerPath)).toBe(crlf);
  });

  it("writes a BOM/CRLF file back as LF without a BOM when it changes", async () => {
    await put(blockerPath, `﻿${(await text(blockerPath)).replaceAll("\n", "\r\n")}`);
    const before = await read(blockerPath);
    await updateEntry(vault, before, { body: "Changed.\r\n" });
    const after = await text(blockerPath);
    expect(after.startsWith("---\nv: 1\n")).toBe(true);
    expect(after).not.toContain("\r");
    expect(after.endsWith("---\nChanged.\n")).toBe(true);
  });
});

describe("projects", () => {
  const project: ProjectFrontmatter = {
    v: 1,
    slug: "lighthouse",
    name: "منارة Lighthouse",
    aliases: ["منارة", "beacon"],
  };

  it("creates projects/<slug>.md and reads it back", async () => {
    const saved = await createProject(vault, project, "A fictional project.\n");
    expect(saved.path).toBe("projects/lighthouse.md");
    const back = await readProject(vault, saved.path);
    expect(back.ok && back.file).toEqual(saved);
    await rejectsWith(createProject(vault, project, ""), "VAULT_FILE_EXISTS");
  });

  it("edits a project but refuses to change its slug", async () => {
    const read = await readProject(vault, "projects/atlas.md");
    if (!read.ok) throw new Error(read.problem.message);
    const saved = await updateProject(vault, read.file, { set: { archived: true } });
    expect(saved.data.archived).toBe(true);
    expect(await text("projects/atlas.md")).toMatch(/^archived: true$/m);
    await rejectsWith(
      updateProject(vault, saved, { set: { slug: "atlas-2" } }),
      "VAULT_DATA_INVALID",
    );
  });
});
