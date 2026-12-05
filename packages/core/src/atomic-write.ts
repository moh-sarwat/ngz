// Atomic saves (ADR-0005): every write goes to a temp file in .ngz/tmp/ and is moved into
// place in one step. Shared by entry and project files, people.yaml and a new vault's files.
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, link, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { NgzError } from "@ngz/contracts";
import { resolveInVault, type VaultPath } from "./vault-path.js";

/** Codes `link` gives on file systems without hard links (FAT, exFAT, some network drives). */
const NO_HARD_LINKS = new Set(["EPERM", "ENOTSUP", "ENOSYS", "EXDEV"]);

/**
 * Writes `text` (or exact bytes) to a temp file in .ngz/tmp/ and moves it into place in one step, so a crash
 * leaves the old file or the new one, never half of each. `create` never replaces a file.
 */
export async function writeAtomic(
  vault: string,
  target: VaultPath,
  text: string | Uint8Array,
  mode: "create" | "replace",
): Promise<void> {
  const tmpDir = resolveInVault(vault, ".ngz/tmp").abs;
  const tmp = join(tmpDir, `${randomUUID()}.tmp`);
  try {
    await mkdir(tmpDir, { recursive: true });
    await mkdir(dirname(target.abs), { recursive: true });
    await writeFile(tmp, text, { encoding: "utf8", flush: true }); // bytes are written as they are
    if (mode === "replace") await rename(tmp, target.abs);
    else await placeNew(tmp, target);
  } catch (cause) {
    if (cause instanceof NgzError) throw cause;
    throw new NgzError("VAULT_WRITE_FAILED", `could not write ${target.rel}`, { cause });
  } finally {
    // Gone already after a rename; after a link or a failure the temp copy is removed.
    await rm(tmp, { force: true });
  }
}

/** Puts the temp file at `target` only if nothing is there (a hard link fails if taken). */
async function placeNew(tmp: string, target: VaultPath): Promise<void> {
  const exists = () => new NgzError("VAULT_FILE_EXISTS", `${target.rel} already exists`);
  try {
    await link(tmp, target.abs);
    return;
  } catch (cause) {
    const code = (cause as NodeJS.ErrnoException).code;
    if (code === "EEXIST") throw exists();
    if (code === undefined || !NO_HARD_LINKS.has(code)) throw cause;
  }
  // No hard links here: an exclusive copy still never replaces a file. A crash mid-copy can
  // leave this new file incomplete, but no existing data is touched.
  try {
    await copyFile(tmp, target.abs, constants.COPYFILE_EXCL);
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "EEXIST") throw exists();
    throw cause;
  }
}
