// Trashing on a file system without hard links (FAT, exFAT, some network drives), and when
// the original cannot be removed (another program holds it open on Windows).
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { moveToTrash } from "./trash.js";

const failRemove = { on: false };

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    link: vi.fn(async () => {
      throw Object.assign(new Error("operation not supported"), { code: "ENOTSUP" });
    }),
    rm: vi.fn(async (...args: Parameters<typeof actual.rm>) => {
      if (failRemove.on && args[1] === undefined) {
        throw Object.assign(new Error("resource busy"), { code: "EBUSY" });
      }
      return actual.rm(...args);
    }),
  };
});

let vault: string;

beforeEach(async () => {
  failRemove.on = false;
  vault = await mkdtemp(join(tmpdir(), "ngz-trash-nolink-"));
  await mkdir(join(vault, "projects"));
});

afterEach(async () => {
  failRemove.on = false;
  await rm(vault, { recursive: true, force: true });
});

it("falls back to an exclusive copy and never overwrites", async () => {
  await mkdir(join(vault, ".trash/projects"), { recursive: true });
  await writeFile(join(vault, ".trash/projects/atlas.md"), "old", "utf8");
  await writeFile(join(vault, "projects/atlas.md"), "new", "utf8");
  const result = await moveToTrash(vault, "projects/atlas.md");
  expect(result.to).toBe(".trash/projects/atlas~2.md");
  expect(await readFile(join(vault, ".trash/projects/atlas.md"), "utf8")).toBe("old");
  expect(await readFile(join(vault, result.to), "utf8")).toBe("new");
  expect(await readdir(join(vault, "projects"))).toEqual([]);
});

it("leaves the file where it was if the original cannot be removed", async () => {
  await writeFile(join(vault, "projects/atlas.md"), "mine", "utf8");
  failRemove.on = true;
  await expect(moveToTrash(vault, "projects/atlas.md")).rejects.toMatchObject({
    code: "VAULT_WRITE_FAILED",
  });
  failRemove.on = false;
  expect(await readFile(join(vault, "projects/atlas.md"), "utf8")).toBe("mine");
  expect(await readdir(join(vault, ".trash/projects"))).toEqual([]);
});
