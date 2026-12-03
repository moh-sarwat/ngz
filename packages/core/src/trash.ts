// Moves entry and project files to .trash/ (docs/VAULT_FORMAT.md §1, ADR-0005 §3). Nothing
// is ever deleted: a file keeps its relative path inside .trash/, and a name already taken
// there gets ~2, ~3, … before its extension, so every trashed copy is kept.
import { constants } from "node:fs";
import { copyFile, link, mkdir, rm, stat } from "node:fs/promises";
import { dirname, posix } from "node:path";
import { NgzError } from "@ngz/contracts";
import { resolveInVault, type VaultPath } from "./vault-path.js";

export interface TrashResult {
  /** Where the file was, from the vault root. */
  from: string;
  /** Where it is now, e.g. `.trash/projects/atlas~2.md`. */
  to: string;
}

/** Codes `link` gives on file systems without hard links (FAT, exFAT, some network drives). */
const NO_HARD_LINKS = new Set(["EPERM", "ENOTSUP", "ENOSYS", "EXDEV"]);

/** More clashes than this for one name means something is wrong; stop rather than loop. */
const MAX_COPIES = 10_000;

/** `projects/atlas.md`, 2 → `projects/atlas~2.md`; a name without extension gets `~2` at the end. */
export function trashName(rel: string, copy: number): string {
  if (copy === 1) return rel;
  const dir = posix.dirname(rel);
  const base = posix.basename(rel);
  const dot = base.lastIndexOf(".");
  const named = dot > 0 ? `${base.slice(0, dot)}~${copy}${base.slice(dot)}` : `${base}~${copy}`;
  return dir === "." ? named : `${dir}/${named}`;
}

/**
 * Moves an entry or project file to `.trash/<same path>`. Throws `VAULT_NOT_TRASHABLE` for
 * any other file, and `VAULT_FILE_NOT_FOUND` if it is not there.
 */
export async function moveToTrash(vault: string, path: string): Promise<TrashResult> {
  const source = resolveInVault(vault, path);
  if (!/^(entries\/.+|projects\/[^/]+)\.md$/.test(source.rel)) {
    throw new NgzError(
      "VAULT_NOT_TRASHABLE",
      `only entry and project files go to the trash: ${source.rel}`,
    );
  }
  let isFile: boolean;
  try {
    isFile = (await stat(source.abs)).isFile();
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== "ENOENT") {
      throw new NgzError("VAULT_READ_FAILED", `could not read ${source.rel}`, { cause });
    }
    isFile = false;
  }
  if (!isFile) throw new NgzError("VAULT_FILE_NOT_FOUND", `${source.rel} does not exist`);

  for (let copy = 1; copy <= MAX_COPIES; copy++) {
    const target = resolveInVault(vault, `.trash/${trashName(source.rel, copy)}`);
    if (await placeAt(source, target)) {
      await removeSource(source, target);
      return { from: source.rel, to: target.rel };
    }
  }
  throw new NgzError("VAULT_WRITE_FAILED", `too many trashed copies of ${source.rel}`);
}

/**
 * Puts the file at `target` without replacing anything there: a hard link, or an exclusive
 * copy where hard links are not supported. Returns false if `target` is taken.
 */
async function placeAt(source: VaultPath, target: VaultPath): Promise<boolean> {
  try {
    await mkdir(dirname(target.abs), { recursive: true });
    try {
      await link(source.abs, target.abs);
      return true;
    } catch (cause) {
      const code = (cause as NodeJS.ErrnoException).code;
      if (code === "EEXIST") return false;
      if (code === undefined || !NO_HARD_LINKS.has(code)) throw cause;
    }
    try {
      await copyFile(source.abs, target.abs, constants.COPYFILE_EXCL);
      return true;
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code === "EEXIST") return false;
      throw cause;
    }
  } catch (cause) {
    throw new NgzError("VAULT_WRITE_FAILED", `could not move ${source.rel} to the trash`, {
      cause,
    });
  }
}

/**
 * Removes the original once its trashed copy exists. If that fails (e.g. another program
 * holds the file open on Windows), the trashed copy is taken back so the file is in one
 * place, unchanged, and the caller can retry.
 */
async function removeSource(source: VaultPath, target: VaultPath): Promise<void> {
  try {
    await rm(source.abs);
  } catch (cause) {
    // Safe: the original is still in place with the same content.
    await rm(target.abs, { force: true });
    throw new NgzError("VAULT_WRITE_FAILED", `could not move ${source.rel} to the trash`, {
      cause,
    });
  }
}
