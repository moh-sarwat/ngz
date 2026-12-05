// Puts a file's earlier bytes back, for undo (ADR-0024 §5, M1.8c). A copy of the file is
// taken before a change; undoing writes that copy back, byte for byte, but only if the file
// is still exactly what the change saved. Anything written since, by NGZ or another program,
// stops the undo and is never overwritten.
import { NgzError } from "@ngz/contracts";
import { writeAtomic } from "./atomic-write.js";
import { readBytes } from "./file-io.js";
import { resolveInVault } from "./vault-path.js";

/** A file's bytes at one moment. */
export interface FileSnapshot {
  /** From the vault root, with `/` separators. */
  readonly path: string;
  readonly bytes: Buffer;
  /** SHA-256 of `bytes`, as hex: the hash reads and saves use. */
  readonly hash: string;
}

/** Copies a vault file's bytes. Throws `VAULT_FILE_NOT_FOUND` if it is not there. */
export async function snapshotFile(vault: string, path: string): Promise<FileSnapshot> {
  const file = resolveInVault(vault, path);
  const read = await readBytes(file.abs, file.rel);
  if (read === null) throw new NgzError("VAULT_FILE_NOT_FOUND", `${file.rel} does not exist`);
  return { path: file.rel, bytes: read.bytes, hash: read.hash };
}

/**
 * Writes `snapshot` back over its file, in one step (ADR-0005), if the file's hash is still
 * `expected`. Throws `VAULT_FILE_NOT_FOUND` if the file is gone and `VAULT_FILE_CHANGED` if
 * it has other bytes; nothing is written then. A file that already holds the snapshot is
 * left alone.
 */
export async function writeBack(
  vault: string,
  snapshot: FileSnapshot,
  expected: string,
): Promise<void> {
  const file = resolveInVault(vault, snapshot.path);
  const current = await readBytes(file.abs, file.rel);
  if (current === null) throw new NgzError("VAULT_FILE_NOT_FOUND", `${file.rel} does not exist`);
  if (current.hash === snapshot.hash) return;
  if (current.hash !== expected) {
    throw new NgzError("VAULT_FILE_CHANGED", `${file.rel} changed on disk since NGZ saved it`);
  }
  await writeAtomic(vault, file, snapshot.bytes, "replace");
}
