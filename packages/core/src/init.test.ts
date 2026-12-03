import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_TYPES, DEFAULT_VAULT_CONFIG, resolveVaultConfig } from "@ngz/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { initVault } from "./init.js";
import { readTypes, readVaultConfig } from "./read.js";
import { scanVault } from "./scan.js";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "ngz-init-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("initVault", () => {
  it("writes ngz.yaml and types.yaml that read back as the defaults", async () => {
    expect(await initVault(dir)).toEqual(["ngz.yaml", "types.yaml"]);
    const config = await readVaultConfig(dir);
    const types = await readTypes(dir);
    if (!config.ok || !types.ok) throw new Error("new vault does not read");
    expect(resolveVaultConfig(config.file.data)).toEqual(DEFAULT_VAULT_CONFIG);
    expect(types.file.data).toEqual(DEFAULT_TYPES);
  });

  it("makes the projects and entries folders, and a vault with no Problems", async () => {
    await initVault(dir);
    expect((await stat(join(dir, "projects"))).isDirectory()).toBe(true);
    expect((await stat(join(dir, "entries"))).isDirectory()).toBe(true);
    expect((await scanVault(dir)).problems).toEqual([]);
  });

  it("creates a folder that does not exist yet", async () => {
    const inner = join(dir, "work", "vault");
    await initVault(inner);
    expect((await readVaultConfig(inner)).ok).toBe(true);
  });

  it("refuses a vault that exists and leaves it untouched", async () => {
    await writeFile(join(dir, "ngz.yaml"), "format: 1\n# mine\n");
    await expect(initVault(dir)).rejects.toMatchObject({ code: "VAULT_FILE_EXISTS" });
    expect(await readFile(join(dir, "ngz.yaml"), "utf8")).toBe("format: 1\n# mine\n");
    await expect(stat(join(dir, "types.yaml"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("refuses a folder holding a types.yaml, writing nothing", async () => {
    await writeFile(join(dir, "types.yaml"), "[]\n");
    await expect(initVault(dir)).rejects.toMatchObject({ code: "VAULT_FILE_EXISTS" });
    await expect(stat(join(dir, "ngz.yaml"))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(join(dir, "types.yaml"), "utf8")).toBe("[]\n");
  });
});
