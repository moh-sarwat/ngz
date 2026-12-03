import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listMarkdown, markdownKind } from "./vault-files.js";

describe("markdownKind", () => {
  it.each([
    ["entries/2026/12/x.md", "entry"],
    ["entries/x.md", "entry"],
    ["entries/2026/12/ملاحظة.md", "entry"],
    ["projects/atlas.md", "project"],
    ["projects/sub/x.md", null],
    ["entries/.hidden/x.md", null],
    ["entries/2026/.x.md", null],
    ["projects/.x.md", null],
    [".trash/entries/x.md", null],
    ["entries/x.txt", null],
    ["entries/2026", null],
    ["notes.md", null],
    ["types.yaml", null],
  ])("%s → %s", (rel, kind) => {
    expect(markdownKind(rel)).toBe(kind);
  });
});

describe("listMarkdown", () => {
  let vault: string;
  const put = async (rel: string) => {
    await mkdir(dirname(join(vault, rel)), { recursive: true });
    await writeFile(join(vault, rel), "x", "utf8");
  };

  beforeEach(async () => {
    vault = await mkdtemp(join(tmpdir(), "ngz-files-"));
    for (const rel of [
      "entries/2026/12/b.md",
      "entries/2026/12/a.md",
      "entries/2026/11/c.md",
      "entries/.sync/d.md",
      "entries/2026/12/notes.txt",
      "projects/atlas.md",
      "projects/old/x.md",
    ]) {
      await put(rel);
    }
    await mkdir(join(vault, "entries/2026/12/folder.md"), { recursive: true });
  });

  afterEach(async () => {
    await rm(vault, { recursive: true, force: true });
  });

  it("lists a folder's entry files, sorted, skipping hidden folders and other files", async () => {
    expect(await listMarkdown(vault, "entries")).toEqual([
      "entries/2026/11/c.md",
      "entries/2026/12/a.md",
      "entries/2026/12/b.md",
    ]);
    expect(await listMarkdown(vault, "projects")).toEqual(["projects/atlas.md"]);
  });

  it("lists one file only when it is there and is a file", async () => {
    expect(await listMarkdown(vault, "entries/2026/12/a.md")).toEqual(["entries/2026/12/a.md"]);
    expect(await listMarkdown(vault, "entries/2026/12/gone.md")).toEqual([]);
    expect(await listMarkdown(vault, "entries/2027/01/gone.md")).toEqual([]);
    expect(await listMarkdown(vault, "entries/2026/12/folder.md")).toEqual([]);
  });

  it("lists nothing for paths NGZ does not index", async () => {
    expect(await listMarkdown(vault, "entries/.sync")).toEqual([]);
    expect(await listMarkdown(vault, "projects/old")).toEqual([]);
    expect(await listMarkdown(vault, "missing")).toEqual([]);
  });
});
