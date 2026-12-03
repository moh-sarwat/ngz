// Reads a whole vault and lists its Problems (docs/VAULT_FORMAT.md §10). A file that does not
// parse is left out. A file that parses but points at something missing (an unknown type,
// project or person) is kept and flagged, so it stays visible and can be fixed (ADR-0007).
import type { Dirent } from "node:fs";
import { readdir } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import {
  type EntryFrontmatter,
  NgzError,
  type PeopleFile,
  type Problem,
  type ProblemCode,
  type ProjectFrontmatter,
  SYSTEM_TYPES,
  type TypeField,
  type TypesFile,
  type VaultConfig,
} from "@ngz/contracts";
import {
  type MarkdownFile,
  type ReadResult,
  readEntry,
  readPeople,
  readProject,
  readTypes,
  readVaultConfig,
  type VaultFile,
} from "./read.js";

export interface VaultScan {
  /** null when the file is unusable; its Problem says why. */
  config: VaultFile<VaultConfig> | null;
  types: VaultFile<TypesFile> | null;
  people: VaultFile<PeopleFile> | null;
  /** Every usable project file, by path. */
  projects: MarkdownFile<ProjectFrontmatter>[];
  /** Every usable entry file, by path, including flagged ones. */
  entries: MarkdownFile<EntryFrontmatter>[];
  /** By path, then code. */
  problems: Problem[];
}

/** Files read at once; enough to keep the disk busy without exhausting file handles. */
const CONCURRENCY = 32;

/** Reads every vault file and runs the checks across files (ADR-0004). */
export async function scanVault(vault: string): Promise<VaultScan> {
  const problems: Problem[] = [];
  const keep = <F>(result: ReadResult<F>): F | null => {
    if (result.ok) return result.file;
    problems.push(result.problem);
    return null;
  };

  const config = keep(await readVaultConfig(vault));
  const types = keep(await readTypes(vault));
  const people = keep(await readPeople(vault));
  const [projectPaths, entryPaths] = await Promise.all([
    listMarkdown(vault, "projects", false),
    listMarkdown(vault, "entries", true),
  ]);
  const projects = (await mapLimit(projectPaths, (p) => readProject(vault, p)))
    .map(keep)
    .filter((f) => f !== null);
  const entries = (await mapLimit(entryPaths, (p) => readEntry(vault, p)))
    .map(keep)
    .filter((f) => f !== null);

  problems.push(...checkAcrossFiles(types?.data ?? null, people?.data ?? null, projects, entries));
  problems.sort((a, b) => compare(a.path, b.path) || compare(a.code, b.code));
  return { config, types, people, projects, entries, problems };
}

/**
 * The checks that need more than one file. Pass null for types or people when that file is
 * unusable: the checks that depend on it are skipped rather than flagging every entry.
 */
export function checkAcrossFiles(
  types: TypesFile | null,
  people: PeopleFile | null,
  projects: readonly MarkdownFile<ProjectFrontmatter>[],
  entries: readonly MarkdownFile<EntryFrontmatter>[],
): Problem[] {
  const problems: Problem[] = [];
  const flag = (path: string, code: ProblemCode, message: string) =>
    problems.push({ path, code, message });

  const handles = people === null ? null : new Set(people.map((p) => p.handle));
  const checkHandle = (path: string, key: string, handle: string | undefined) => {
    if (handle !== undefined && handles !== null && !handles.has(handle)) {
      flag(path, "PERSON_UNKNOWN", `${key}: "${handle}" is not in people.yaml`);
    }
  };

  const slugs = new Set<string>();
  for (const project of projects) {
    const stem = project.path.slice("projects/".length, -".md".length);
    slugs.add(stem);
    if (project.data.slug !== stem) {
      flag(
        project.path,
        "SLUG_MISMATCH",
        `slug: "${project.data.slug}" differs from the file name "${stem}"`,
      );
    }
    checkHandle(project.path, "owner", project.data.owner);
  }

  const fieldsByType = new Map<string, readonly TypeField[]>(SYSTEM_TYPES.map((key) => [key, []]));
  for (const type of types ?? []) fieldsByType.set(type.key, type.fields ?? []);

  const pathsById = new Map<string, string[]>();
  for (const entry of entries) {
    const { path, data } = entry;
    pathsById.set(data.id, [...(pathsById.get(data.id) ?? []), path]);

    if (types !== null) {
      const allowed = fieldsByType.get(data.type);
      if (allowed === undefined) {
        flag(path, "TYPE_UNKNOWN", `type: "${data.type}" is not in types.yaml`);
      } else {
        for (const field of ["owner", "due"] as const) {
          if (data[field] !== undefined && !allowed.includes(field)) {
            flag(path, "FIELD_NOT_ALLOWED", `${field}: type "${data.type}" does not use ${field}`);
          }
        }
      }
    }
    if (data.project !== undefined && !slugs.has(data.project)) {
      flag(path, "PROJECT_MISSING", `project: no file projects/${data.project}.md`);
    }
    data.people?.forEach((handle, i) => {
      checkHandle(path, `people.${i}`, handle);
    });
    checkHandle(path, "owner", data.owner);
  }

  for (const [id, paths] of pathsById) {
    if (paths.length < 2) continue;
    for (const path of paths) {
      const others = paths.filter((p) => p !== path).join(", ");
      flag(path, "DUPLICATE_ID", `id: ${id} is also used by ${others}`);
    }
  }
  return problems;
}

/**
 * Paths of `.md` files under `dir` (from the vault root, `/` separators), sorted. Folders
 * and files whose names start with a dot are skipped, like sync tools' hidden files.
 */
async function listMarkdown(vault: string, dir: string, recursive: boolean): Promise<string[]> {
  const root = resolve(vault);
  const out: string[] = [];
  const walk = async (abs: string): Promise<void> => {
    let found: Dirent[];
    try {
      found = await readdir(abs, { withFileTypes: true });
    } catch (cause) {
      const code = (cause as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ENOTDIR") return;
      const rel = relative(root, abs).split(sep).join("/");
      throw new NgzError("VAULT_READ_FAILED", `could not list ${rel}`, { cause });
    }
    for (const item of found) {
      if (item.name.startsWith(".")) continue;
      const child = join(abs, item.name);
      if (item.isDirectory() && recursive) await walk(child);
      else if (item.isFile() && item.name.endsWith(".md")) {
        out.push(relative(root, child).split(sep).join("/"));
      }
    }
  };
  await walk(join(root, dir));
  return out.sort(compare);
}

/** Runs `fn` over `items`, at most CONCURRENCY at a time, keeping the order of `items`. */
async function mapLimit<T, R>(items: readonly T[], fn: (item: T) => Promise<R>): Promise<R[]> {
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
function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
