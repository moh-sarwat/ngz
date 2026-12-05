// Writing a file's earlier bytes back, for undo: only over exactly what NGZ saved.
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { snapshotFile, writeBack } from "./restore.js";

let vault: string;
const path = "entries/2026/12/2026-12-02T1420_note_01JE8ZK3QF.md";

beforeEach(async () => {
  vault = await mkdtemp(join(tmpdir(), "ngz-restore-"));
});

afterEach(async () => {
  await rm(vault, { recursive: true, force: true });
});

async function write(rel: string, bytes: string | Buffer): Promise<void> {
  await mkdir(dirname(join(vault, rel)), { recursive: true });
  await writeFile(join(vault, rel), bytes);
}

const read = (rel: string) => readFile(join(vault, rel));

describe("snapshotFile and writeBack", () => {
  it("puts the bytes back over what NGZ saved", async () => {
    await write(path, "before");
    const before = await snapshotFile(vault, path);
    await write(path, "after");
    const after = (await snapshotFile(vault, path)).hash;
    await writeBack(vault, before, after);
    expect((await read(path)).toString("utf8")).toBe("before");
  });

  it("keeps the bytes exactly: a BOM, CRLF and bytes that are not UTF-8", async () => {
    const bytes = Buffer.concat([
      Buffer.from("﻿---\r\nv: 1\r\n---\r\nنص\r\n", "utf8"),
      Buffer.from([0xff, 0xfe]),
    ]);
    await write(path, bytes);
    const before = await snapshotFile(vault, path);
    await write(path, "after");
    await writeBack(vault, before, (await snapshotFile(vault, path)).hash);
    expect((await read(path)).equals(bytes)).toBe(true);
  });

  it("never overwrites a file that changed since", async () => {
    await write(path, "before");
    const before = await snapshotFile(vault, path);
    await write(path, "after");
    const after = (await snapshotFile(vault, path)).hash;
    await write(path, "edited by hand");
    await expect(writeBack(vault, before, after)).rejects.toMatchObject({
      code: "VAULT_FILE_CHANGED",
    });
    expect((await read(path)).toString("utf8")).toBe("edited by hand");
  });

  it("leaves a file that already holds the bytes", async () => {
    await write(path, "before");
    const before = await snapshotFile(vault, path);
    await writeBack(vault, before, "a hash it never had");
    expect((await read(path)).toString("utf8")).toBe("before");
  });

  it("reports a file that is gone, and writes nothing", async () => {
    await write(path, "before");
    const before = await snapshotFile(vault, path);
    await rm(join(vault, path));
    await expect(writeBack(vault, before, before.hash)).rejects.toMatchObject({
      code: "VAULT_FILE_NOT_FOUND",
    });
    await expect(read(path)).rejects.toThrow();
  });

  it("reports a missing file to copy, and a path outside the vault", async () => {
    await expect(snapshotFile(vault, path)).rejects.toMatchObject({
      code: "VAULT_FILE_NOT_FOUND",
    });
    await expect(snapshotFile(vault, "../x.md")).rejects.toMatchObject({
      code: "VAULT_PATH_OUTSIDE",
    });
  });
});
