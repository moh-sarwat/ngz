// Moving files to .trash/: nothing is deleted, nothing in the trash is overwritten.
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { moveToTrash, trashName } from "./trash.js";

let vault: string;

beforeEach(async () => {
  vault = await mkdtemp(join(tmpdir(), "ngz-trash-"));
});

afterEach(async () => {
  await rm(vault, { recursive: true, force: true });
});

async function write(rel: string, text: string): Promise<void> {
  await mkdir(dirname(join(vault, rel)), { recursive: true });
  await writeFile(join(vault, rel), text, "utf8");
}

const read = (rel: string) => readFile(join(vault, rel), "utf8");

async function allFiles(dir = vault): Promise<string[]> {
  const found = await readdir(dir, { recursive: true, withFileTypes: true });
  return found
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)).replaceAll("\\", "/"))
    .sort();
}

describe("trashName", () => {
  it.each([
    ["projects/atlas.md", 1, "projects/atlas.md"],
    ["projects/atlas.md", 2, "projects/atlas~2.md"],
    ["entries/2026/12/a.b.md", 3, "entries/2026/12/a.b~3.md"],
    ["notes", 2, "notes~2"],
    ["dir/.md", 2, "dir/.md~2"],
  ])("%s, copy %i → %s", (rel, copy, expected) => {
    expect(trashName(rel, copy)).toBe(expected);
  });
});

describe("moveToTrash", () => {
  const entry = "entries/2026/12/2026-12-02T1420_blocker_01JE8ZK3QF.md";

  it("moves a file to the same path under .trash/", async () => {
    await write(entry, "blocker");
    expect(await moveToTrash(vault, entry)).toEqual({ from: entry, to: `.trash/${entry}` });
    expect(await allFiles()).toEqual([`.trash/${entry}`]);
    expect(await read(`.trash/${entry}`)).toBe("blocker");
  });

  it("never overwrites: later copies get ~2, ~3", async () => {
    const path = "projects/atlas.md";
    for (const text of ["first", "second", "third"]) {
      await write(path, text);
      await moveToTrash(vault, path);
    }
    expect(await allFiles()).toEqual([
      ".trash/projects/atlas.md",
      ".trash/projects/atlas~2.md",
      ".trash/projects/atlas~3.md",
    ]);
    expect(await read(".trash/projects/atlas~3.md")).toBe("third");
  });

  it("skips a ~2 that is already taken", async () => {
    await write(".trash/projects/atlas.md", "a");
    await write(".trash/projects/atlas~2.md", "b");
    await write("projects/atlas.md", "c");
    expect((await moveToTrash(vault, "projects/atlas.md")).to).toBe(".trash/projects/atlas~3.md");
    expect(await read(".trash/projects/atlas~2.md")).toBe("b");
  });

  it("handles Arabic file names and either separator", async () => {
    await write("entries/2026/12/ملاحظة.md", "نص");
    const result = await moveToTrash(vault, "entries\\2026\\12\\ملاحظة.md");
    expect(result.to).toBe(".trash/entries/2026/12/ملاحظة.md");
    expect(await read(result.to)).toBe("نص");
  });

  it.each([
    "ngz.yaml",
    "types.yaml",
    "people.yaml",
    "projects/sub/x.md",
    "projects/atlas.txt",
    ".trash/projects/atlas.md",
    ".ngz/index.sqlite",
    "templates/brief.md",
  ])("refuses %s", async (path) => {
    await write(path, "keep");
    await expect(moveToTrash(vault, path)).rejects.toMatchObject({
      code: "VAULT_NOT_TRASHABLE",
    });
    expect(await read(path)).toBe("keep");
  });

  it("refuses a path outside the vault", async () => {
    await expect(moveToTrash(vault, "../projects/x.md")).rejects.toMatchObject({
      code: "VAULT_PATH_OUTSIDE",
    });
  });

  it("reports a missing file", async () => {
    await expect(moveToTrash(vault, "projects/gone.md")).rejects.toMatchObject({
      code: "VAULT_FILE_NOT_FOUND",
    });
  });

  it("reports a folder named like a file as missing", async () => {
    await mkdir(join(vault, "projects/dir.md"), { recursive: true });
    await expect(moveToTrash(vault, "projects/dir.md")).rejects.toMatchObject({
      code: "VAULT_FILE_NOT_FOUND",
    });
  });

  it("property: trashing never loses a file's content", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.tuple(fc.constantFrom("a", "b"), fc.string()), { minLength: 1, maxLength: 6 }),
        async (moves) => {
          const dir = await mkdtemp(join(tmpdir(), "ngz-trash-prop-"));
          try {
            for (const [name, text] of moves) {
              await mkdir(join(dir, "projects"), { recursive: true });
              await writeFile(join(dir, `projects/${name}.md`), text, "utf8");
              await moveToTrash(dir, `projects/${name}.md`);
            }
            const files = await allFiles(dir);
            expect(files).toHaveLength(moves.length);
            const kept = await Promise.all(files.map((f) => readFile(join(dir, f), "utf8")));
            expect(kept.sort()).toEqual(moves.map(([, text]) => text).sort());
          } finally {
            await rm(dir, { recursive: true, force: true });
          }
        },
      ),
      { numRuns: 25 },
    );
  });
});
