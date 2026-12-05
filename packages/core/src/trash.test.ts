// Moving files to .trash/: nothing is deleted, nothing in the trash is overwritten.

import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { moveToTrash, restoreFromTrash, trashName } from "./trash.js";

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
const hashOf = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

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

  it("handles Arabic file names", async () => {
    await write("entries/2026/12/ملاحظة.md", "نص");
    const result = await moveToTrash(vault, "entries/2026/12/ملاحظة.md");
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

describe("moveToTrash with a hash", () => {
  const entry = "entries/2026/12/2026-12-02T1420_blocker_01JE8ZK3QF.md";

  it("moves the file while it still has the hash", async () => {
    await write(entry, "blocker");
    await moveToTrash(vault, entry, { hash: hashOf("blocker") });
    expect(await allFiles()).toEqual([`.trash/${entry}`]);
  });

  it("leaves a file that changed since", async () => {
    await write(entry, "changed by hand");
    await expect(moveToTrash(vault, entry, { hash: hashOf("blocker") })).rejects.toMatchObject({
      code: "VAULT_FILE_CHANGED",
    });
    expect(await allFiles()).toEqual([entry]);
  });
});

describe("restoreFromTrash", () => {
  const entry = "entries/2026/12/2026-12-02T1420_blocker_01JE8ZK3QF.md";

  it("puts a trashed file back where it was", async () => {
    await write(entry, "blocker");
    const moved = await moveToTrash(vault, entry);
    expect(await restoreFromTrash(vault, moved.to, moved.from)).toEqual({
      from: `.trash/${entry}`,
      to: entry,
    });
    expect(await allFiles()).toEqual([entry]);
    expect(await read(entry)).toBe("blocker");
  });

  it("puts back the copy named, leaving older copies in the trash", async () => {
    const path = "projects/atlas.md";
    for (const text of ["first", "second"]) {
      await write(path, text);
      await moveToTrash(vault, path);
    }
    await restoreFromTrash(vault, ".trash/projects/atlas~2.md", path);
    expect(await allFiles()).toEqual([".trash/projects/atlas.md", path]);
    expect(await read(path)).toBe("second");
  });

  it("never replaces a file that took the old place", async () => {
    await write(entry, "old");
    const moved = await moveToTrash(vault, entry);
    await write(entry, "new");
    await expect(restoreFromTrash(vault, moved.to, moved.from)).rejects.toMatchObject({
      code: "VAULT_FILE_EXISTS",
    });
    expect(await read(entry)).toBe("new");
    expect(await read(moved.to)).toBe("old");
  });

  it("leaves a trashed file that changed since", async () => {
    await write(entry, "old");
    const moved = await moveToTrash(vault, entry);
    await write(moved.to, "edited in the trash");
    await expect(
      restoreFromTrash(vault, moved.to, moved.from, { hash: hashOf("old") }),
    ).rejects.toMatchObject({ code: "VAULT_FILE_CHANGED" });
    expect(await allFiles()).toEqual([moved.to]);
  });

  it("reports a trashed file that is gone", async () => {
    await expect(restoreFromTrash(vault, `.trash/${entry}`, entry)).rejects.toMatchObject({
      code: "VAULT_FILE_NOT_FOUND",
    });
  });

  it.each([
    [entry, entry],
    [".trash/ngz.yaml", "ngz.yaml"],
    [`.trash/${entry}`, "types.yaml"],
    [`.trash/${entry}`, ".trash/x.md"],
  ])("refuses %s → %s", async (from, to) => {
    await write(from, "keep");
    await expect(restoreFromTrash(vault, from, to)).rejects.toMatchObject({
      code: "VAULT_NOT_TRASHABLE",
    });
    expect(await read(from)).toBe("keep");
  });

  it("refuses a path outside the vault", async () => {
    await expect(restoreFromTrash(vault, ".trash/../../x.md", entry)).rejects.toMatchObject({
      code: "VAULT_PATH_OUTSIDE",
    });
  });
});
