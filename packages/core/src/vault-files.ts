// Which files in a vault are entries and projects, and how to list them. One rule shared by
// the scan and the index, so an incremental update sees the same files as a full read.
// Internal: not exported from the package.
import type { Dirent } from "node:fs";
import { readdir } from "node:fs/promises";
import { NgzError } from "@ngz/contracts";
import { resolveInVault } from "./vault-path.js";

const ENTRY = /^entries\/(?:[^./][^/]*\/)*[^./][^/]*\.md$/;
const PROJECT = /^projects\/[^./][^/]*\.md$/;

/**
 * What kind of vault file `rel` is (from the vault root, `/` separators), or null when NGZ
 * does not read it. Entries may sit in any folder under entries/; projects sit directly in
 * projects/. Files and folders whose names start with a dot are skipped, like sync tools'
 * hidden files.
 */
export function markdownKind(rel: string): "entry" | "project" | null {
  if (ENTRY.test(rel)) return "entry";
  if (PROJECT.test(rel)) return "project";
  return null;
}

/** Whether a folder could hold entry or project files, so it is worth listing. */
function mayHoldMarkdown(dir: string): boolean {
  if (dir.split("/").some((part) => part.startsWith("."))) return false;
  return dir === "projects" || dir === "entries" || dir.startsWith("entries/");
}

/**
 * Entry and project files at or under `rel`, sorted: `[rel]` for such a file, the files
 * inside for a folder, `[]` when nothing is there.
 */
export async function listMarkdown(vault: string, rel: string): Promise<string[]> {
  const out: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    let found: Dirent[];
    try {
      found = await readdir(resolveInVault(vault, dir).abs, { withFileTypes: true });
    } catch (cause) {
      const code = (cause as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ENOTDIR") return;
      throw new NgzError("VAULT_READ_FAILED", `could not list ${dir}`, { cause });
    }
    for (const item of found) {
      const child = `${dir}/${item.name}`;
      if (item.isDirectory() && mayHoldMarkdown(child)) await walk(child);
      else if (item.isFile() && markdownKind(child) !== null) out.push(child);
    }
  };

  if (markdownKind(rel) !== null) {
    // A single file: list its folder so a file counts exactly when a full listing has it.
    const dir = rel.slice(0, rel.lastIndexOf("/"));
    try {
      const found = await readdir(resolveInVault(vault, dir).abs, { withFileTypes: true });
      const name = rel.slice(dir.length + 1);
      if (found.some((item) => item.name === name && item.isFile())) out.push(rel);
    } catch (cause) {
      const code = (cause as NodeJS.ErrnoException).code;
      if (code !== "ENOENT" && code !== "ENOTDIR") {
        throw new NgzError("VAULT_READ_FAILED", `could not list ${dir}`, { cause });
      }
    }
  } else if (mayHoldMarkdown(rel)) {
    await walk(rel);
  }
  return out.sort(compare);
}

/** Files read at once; enough to keep the disk busy without exhausting file handles. */
const CONCURRENCY = 32;

/** Runs `fn` over `items`, at most CONCURRENCY at a time, keeping the order of `items`. */
export async function mapLimit<T, R>(
  items: readonly T[],
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker));
  return results;
}

/** Code-unit order: the same on every OS and locale, unlike localeCompare. */
export function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
