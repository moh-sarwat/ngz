// Creating a file on a file system without hard links (FAT, exFAT, some network drives).
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ProjectFrontmatter } from "@ngz/contracts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createProject } from "./write.js";

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    link: vi.fn(async () => {
      throw Object.assign(new Error("operation not supported"), { code: "ENOTSUP" });
    }),
  };
});

let vault: string;

beforeEach(async () => {
  vault = await mkdtemp(join(tmpdir(), "ngz-nolink-"));
});

afterEach(async () => {
  await rm(vault, { recursive: true, force: true });
});

const project: ProjectFrontmatter = { v: 1, slug: "atlas", name: "Atlas" };

it("falls back to an exclusive copy", async () => {
  const saved = await createProject(vault, project, "body\n");
  expect(await readFile(join(vault, saved.path), "utf8")).toContain("name: Atlas");
});

it("still never replaces an existing file", async () => {
  await mkdir(join(vault, "projects"));
  await writeFile(join(vault, "projects/atlas.md"), "theirs", "utf8");
  await expect(createProject(vault, project, "mine")).rejects.toMatchObject({
    code: "VAULT_FILE_EXISTS",
  });
  expect(await readFile(join(vault, "projects/atlas.md"), "utf8")).toBe("theirs");
});
