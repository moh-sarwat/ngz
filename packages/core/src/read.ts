// Reads vault files into checked data, or into a Problem saying why the file can't be used
// (docs/VAULT_FORMAT.md §2, §10). Checks here cover one file; checks across files are
// made when the vault is scanned (ADR-0004).
import {
  ENTRY_VERSION,
  EntryFrontmatter,
  NgzError,
  PeopleFile,
  PROJECT_VERSION,
  type Problem,
  type ProblemCode,
  ProjectFrontmatter,
  TypesFile,
  VAULT_FORMAT_VERSION,
  VaultConfig,
} from "@ngz/contracts";
import { parseDocument } from "yaml";
import type { z } from "zod";
import { describeIssues, readText } from "./file-io.js";
import { normaliseText, splitFrontmatter } from "./frontmatter.js";
import { resolveInVault } from "./vault-path.js";

/** A file NGZ read and checked. */
export interface VaultFile<T> {
  /** Path from the vault root, `/` separators. */
  path: string;
  data: T;
  /** SHA-256 of the bytes read, or null when an optional file does not exist. A save
   *  compares it with the file on disk to refuse overwriting another app's edit (ADR-0005). */
  hash: string | null;
}

/** An entry or project file: frontmatter plus Markdown body. */
export interface MarkdownFile<T> extends VaultFile<T> {
  body: string;
}

export type ReadResult<F> = { ok: true; file: F } | { ok: false; problem: Problem };

function problem(
  path: string,
  code: ProblemCode,
  message: string,
): { ok: false; problem: Problem } {
  return { ok: false, problem: { path, code, message } };
}

/**
 * Parses YAML text and checks it against `schema`. `version` names the key holding the
 * format version (`v` or `format`) and the newest one this build reads for that kind of
 * file: a newer one gets its own Problem code, since the file is likely fine and NGZ is
 * what's out of date.
 */
function parseYaml<S extends z.ZodType>(
  text: string,
  rel: string,
  schema: S,
  version?: { key: string; newest: number },
): { ok: true; data: z.infer<S> } | { ok: false; problem: Problem } {
  const doc = parseDocument(text);
  const yamlError = doc.errors[0];
  if (yamlError) return problem(rel, "YAML_INVALID", yamlError.message);
  const value: unknown = doc.toJS();
  if (version && typeof value === "object" && value !== null && !Array.isArray(value)) {
    const found = (value as Record<string, unknown>)[version.key];
    if (typeof found === "number" && found > version.newest) {
      return problem(
        rel,
        "VERSION_TOO_NEW",
        `${version.key}: ${found} is newer than this version of NGZ understands (${version.newest})`,
      );
    }
  }
  const result = schema.safeParse(value);
  if (!result.success) return problem(rel, "SCHEMA_INVALID", describeIssues(result.error));
  return { ok: true, data: result.data };
}

async function readMarkdown<S extends z.ZodType>(
  vault: string,
  path: string,
  schema: S,
  newest: number,
): Promise<ReadResult<MarkdownFile<z.infer<S>>>> {
  const { abs, rel } = resolveInVault(vault, path);
  const read = await readText(abs, rel);
  if (read === null) return problem(rel, "FILE_MISSING", "the file does not exist");
  const split = splitFrontmatter(read.text);
  if (split === null) {
    return problem(rel, "FRONTMATTER_MISSING", "the file must start with a --- frontmatter block");
  }
  const parsed = parseYaml(split.yaml, rel, schema, { key: "v", newest });
  if (!parsed.ok) return parsed;
  return { ok: true, file: { path: rel, data: parsed.data, body: split.body, hash: read.hash } };
}

/** Reads an entry file, e.g. `entries/2026/12/2026-12-02T1420_blocker_01JE8ZK3QF.md`. */
export function readEntry(vault: string, path: string) {
  return readMarkdown(vault, path, EntryFrontmatter, ENTRY_VERSION);
}

/** Reads a project file, e.g. `projects/atlas.md`. */
export function readProject(vault: string, path: string) {
  return readMarkdown(vault, path, ProjectFrontmatter, PROJECT_VERSION);
}

/** Reads `types.yaml`; it is required, so a missing file is a Problem. */
export async function readTypes(vault: string): Promise<ReadResult<VaultFile<TypesFile>>> {
  const { abs, rel } = resolveInVault(vault, "types.yaml");
  const read = await readText(abs, rel);
  if (read === null) return problem(rel, "FILE_MISSING", "types.yaml is required");
  const parsed = parseYaml(normaliseText(read.text), rel, TypesFile);
  if (!parsed.ok) return parsed;
  return { ok: true, file: { path: rel, data: parsed.data, hash: read.hash } };
}

/** Reads `people.yaml`; it is optional (§5), so a missing or empty file means no people. */
export async function readPeople(vault: string): Promise<ReadResult<VaultFile<PeopleFile>>> {
  const { abs, rel } = resolveInVault(vault, "people.yaml");
  const read = await readText(abs, rel);
  if (read === null) return { ok: true, file: { path: rel, data: [], hash: null } };
  const text = normaliseText(read.text);
  if (text.trim() === "") return { ok: true, file: { path: rel, data: [], hash: read.hash } };
  const parsed = parseYaml(text, rel, PeopleFile);
  if (!parsed.ok) return parsed;
  return { ok: true, file: { path: rel, data: parsed.data, hash: read.hash } };
}

/**
 * Reads `ngz.yaml`. Its presence is what makes a folder a vault (§1), so a missing file
 * throws `VAULT_NOT_FOUND` rather than returning a Problem.
 */
export async function readVaultConfig(vault: string): Promise<ReadResult<VaultFile<VaultConfig>>> {
  const { abs, rel } = resolveInVault(vault, "ngz.yaml");
  const read = await readText(abs, rel);
  if (read === null) throw new NgzError("VAULT_NOT_FOUND", `no ngz.yaml in ${vault}`);
  const parsed = parseYaml(normaliseText(read.text), rel, VaultConfig, {
    key: "format",
    newest: VAULT_FORMAT_VERSION,
  });
  if (!parsed.ok) return parsed;
  return { ok: true, file: { path: rel, data: parsed.data, hash: read.hash } };
}
