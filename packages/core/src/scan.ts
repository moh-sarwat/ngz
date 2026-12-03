// Reads a whole vault and lists its Problems (docs/VAULT_FORMAT.md §10). A file that does not
// parse is left out. A file that parses but points at something missing (an unknown type,
// project or person) is kept and flagged, so it stays visible and can be fixed (ADR-0007).
import {
  type EntryFrontmatter,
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
import { compare, listMarkdown, mapLimit } from "./vault-files.js";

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

/** Reads every project file: the usable ones by path, and a Problem for each one that is not. */
export async function readProjects(
  vault: string,
): Promise<{ projects: MarkdownFile<ProjectFrontmatter>[]; problems: Problem[] }> {
  const problems: Problem[] = [];
  const projects: MarkdownFile<ProjectFrontmatter>[] = [];
  const paths = await listMarkdown(vault, "projects");
  for (const result of await mapLimit(paths, (p) => readProject(vault, p))) {
    if (result.ok) projects.push(result.file);
    else problems.push(result.problem);
  }
  return { projects, problems };
}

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
    listMarkdown(vault, "projects"),
    listMarkdown(vault, "entries"),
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

/** The parts of an entry the checks across files look at. */
export interface CheckedEntry {
  path: string;
  data: Pick<EntryFrontmatter, "id" | "type" | "project" | "people" | "owner" | "due">;
}

/** The parts of a project the checks across files look at. */
export interface CheckedProject {
  path: string;
  data: Pick<ProjectFrontmatter, "slug" | "owner">;
}

/**
 * The checks that need more than one file. Give `entries` in path order, as the scan does,
 * so duplicate-id messages list the other files in a stable order. Pass null for types or people when that file is
 * unusable: the checks that depend on it are skipped rather than flagging every entry.
 */
export function checkAcrossFiles(
  types: TypesFile | null,
  people: PeopleFile | null,
  projects: readonly CheckedProject[],
  entries: readonly CheckedEntry[],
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
