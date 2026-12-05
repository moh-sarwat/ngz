// Moves entry and project files to .trash/ (docs/VAULT_FORMAT.md §1, ADR-0005 §3), and back
// (undo, M1.8c). Nothing is ever deleted: a file keeps its relative path inside .trash/, and
// a name already taken there gets ~2, ~3, … before its extension, so every trashed copy is
// kept. Putting a file back never replaces one that took its place.
import { constants } from "node:fs";
import { copyFile, link, mkdir, rm, stat } from "node:fs/promises";
import { dirname, posix } from "node:path";
import { NgzError } from "@ngz/contracts";
import { readText } from "./file-io.js";
import { resolveInVault, type VaultPath } from "./vault-path.js";

export interface TrashResult {
  /** Where the file was, from the vault root. */
  from: string;
  /** Where it is now, e.g. `.trash/projects/atlas~2.md`. */
  to: string;
}

/** Files that can go to the trash: entries and projects. */
const TRASHABLE = /^(entries\/.+|projects\/[^/]+)\.md$/;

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

export interface TrashOptions {
  /** Move the file only if its bytes still have this hash; `VAULT_FILE_CHANGED` if not. */
  readonly hash?: string | undefined;
}

/**
 * Moves an entry or project file to `.trash/<same path>`. Throws `VAULT_NOT_TRASHABLE` for
 * any other file, `VAULT_FILE_NOT_FOUND` if it is not there, and `VAULT_FILE_CHANGED` if
 * `options.hash` is given and the file no longer has it.
 */
export async function moveToTrash(
  vault: string,
  path: string,
  options: TrashOptions = {},
): Promise<TrashResult> {
  const source = resolveInVault(vault, path);
  if (!TRASHABLE.test(source.rel)) {
    throw new NgzError(
      "VAULT_NOT_TRASHABLE",
      `only entry and project files go to the trash: ${source.rel}`,
    );
  }
  await checkFile(source, options.hash);

  for (let copy = 1; copy <= MAX_COPIES; copy++) {
    const target = resolveInVault(vault, `.trash/${trashName(source.rel, copy)}`);
    if (await placeAt(source, target, "move to the trash")) {
      await removeSource(source, target, "move to the trash");
      return { from: source.rel, to: target.rel };
    }
  }
  throw new NgzError("VAULT_WRITE_FAILED", `too many trashed copies of ${source.rel}`);
}

/**
 * Puts a trashed file back: `trashed` (e.g. `.trash/entries/…~2.md`) moves to `to`, the
 * path it was trashed from (`TrashResult`). Throws `VAULT_NOT_TRASHABLE` unless `trashed`
 * is in .trash/ and `to` is an entry or project path, `VAULT_FILE_NOT_FOUND` if the trashed
 * file is gone, `VAULT_FILE_CHANGED` if `options.hash` is given and it no longer has it,
 * and `VAULT_FILE_EXISTS` if a file is at `to` now: that file is never replaced.
 */
export async function restoreFromTrash(
  vault: string,
  trashed: string,
  to: string,
  options: TrashOptions = {},
): Promise<TrashResult> {
  const source = resolveInVault(vault, trashed);
  const target = resolveInVault(vault, to);
  const inTrash = source.rel.startsWith(".trash/") && TRASHABLE.test(source.rel.slice(7));
  if (!inTrash || !TRASHABLE.test(target.rel)) {
    throw new NgzError(
      "VAULT_NOT_TRASHABLE",
      `only entry and project files come back from the trash: ${source.rel} → ${target.rel}`,
    );
  }
  await checkFile(source, options.hash);
  if (!(await placeAt(source, target, "put back from the trash"))) {
    throw new NgzError("VAULT_FILE_EXISTS", `${target.rel} already exists; ${source.rel} stays`);
  }
  await removeSource(source, target, "put back from the trash");
  return { from: source.rel, to: target.rel };
}

/** Throws `VAULT_FILE_NOT_FOUND` unless `file` is a file, and `VAULT_FILE_CHANGED` unless it has `hash`. */
async function checkFile(file: VaultPath, hash: string | undefined): Promise<void> {
  let isFile: boolean;
  try {
    isFile = (await stat(file.abs)).isFile();
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== "ENOENT") {
      throw new NgzError("VAULT_READ_FAILED", `could not read ${file.rel}`, { cause });
    }
    isFile = false;
  }
  if (!isFile) throw new NgzError("VAULT_FILE_NOT_FOUND", `${file.rel} does not exist`);
  if (hash === undefined) return;
  const current = await readText(file.abs, file.rel);
  if (current === null) throw new NgzError("VAULT_FILE_NOT_FOUND", `${file.rel} does not exist`);
  if (current.hash !== hash) {
    throw new NgzError("VAULT_FILE_CHANGED", `${file.rel} changed on disk since NGZ last saw it`);
  }
}

/**
 * Puts the file at `target` without replacing anything there: a hard link, or an exclusive
 * copy where hard links are not supported. Returns false if `target` is taken.
 */
async function placeAt(source: VaultPath, target: VaultPath, what: string): Promise<boolean> {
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
    throw new NgzError("VAULT_WRITE_FAILED", `could not ${what}: ${source.rel}`, { cause });
  }
}

/**
 * Removes the original once its new copy exists. If that fails (e.g. another program
 * holds the file open on Windows), the new copy is taken back so the file is in one place,
 * unchanged, and the caller can retry.
 */
async function removeSource(source: VaultPath, target: VaultPath, what: string): Promise<void> {
  try {
    await rm(source.abs);
  } catch (cause) {
    // Safe: the original is still in place with the same content.
    await rm(target.abs, { force: true });
    throw new NgzError("VAULT_WRITE_FAILED", `could not ${what}: ${source.rel}`, { cause });
  }
}
