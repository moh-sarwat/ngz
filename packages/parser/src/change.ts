// Changing an entry from a list without opening it (ADR-0024): `t`, `p` and `d` change one
// field, and `x` resolves an open loop with a new `resolution` entry; `s` on the project
// screen sets a project's status with a new `status` entry (ADR-0025 §3). A changed file keeps
// its name (VAULT_FORMAT §3), its other fields, its body and any keys NGZ does not know.
import {
  type EntryChange,
  type EntryFrontmatter,
  NgzError,
  type ProjectStatus,
  type ReadDate,
  SYSTEM_TYPES,
} from "@ngz/contracts";
import { type FieldChanges, type MarkdownFile, readEntry, updateEntry } from "@ngz/core";
import { ulid } from "ulid";
import { type CaptureVault, createNamed } from "./capture.js";
import { type DateDirection, occurredTimestamp, parseDate } from "./dates.js";

export interface Changed {
  readonly path: string;
  readonly entry: EntryFrontmatter;
  /** False when the field already had the value, so the file was left alone. */
  readonly changed: boolean;
  /** The hash of the file as it is now, for undo. */
  readonly hash: string | null;
}

function isSystemType(type: string): boolean {
  return (SYSTEM_TYPES as readonly string[]).includes(type);
}

function invalid(message: string): NgzError {
  return new NgzError("VAULT_DATA_INVALID", message);
}

/** Reads an entry, telling a file that is gone from one that cannot be read. */
async function readOrThrow(vault: string, path: string): Promise<MarkdownFile<EntryFrontmatter>> {
  const read = await readEntry(vault, path);
  if (read.ok) return read.file;
  const code = read.problem.code === "FILE_MISSING" ? "VAULT_FILE_NOT_FOUND" : "VAULT_FILE_INVALID";
  throw new NgzError(code, `${read.problem.path}: ${read.problem.message}`);
}

/** Whether entries of this type have a due date, so `d` changes `due` (ADR-0024 §7). */
export function typeHasDue(vault: CaptureVault, type: string): boolean {
  return vault.types.some((t) => t.key === type && (t.fields?.includes("due") ?? false));
}

/** Whether entries of this type are open loops until resolved. */
export function typeIsLoop(vault: CaptureVault, type: string): boolean {
  return vault.types.some((t) => t.key === type && t.loop);
}

/** Reads `text` as one whole date, as `^` (past) or `due:` (future) would; a due date has no time. */
export function readDateText(
  vault: CaptureVault,
  text: string,
  direction: DateDirection,
  now: Date = new Date(),
): ReadDate | undefined {
  if (text.trim() === "") return undefined;
  return parseDate(text, direction, now, vault.dateLocale);
}

/** The new `occurred`: the date read, at the time said or else the entry's own clock time. */
function newOccurred(old: string, when: ReadDate, now: Date): string {
  if (when.time === undefined && when.date === old.slice(0, 10)) return old;
  return occurredTimestamp({ date: when.date, time: when.time ?? old.slice(11, 16) }, now);
}

/** The field and value a change sets, checked against the vault's types and projects. */
function fieldFor(
  vault: CaptureVault,
  old: EntryFrontmatter,
  change: EntryChange,
  now: Date,
): FieldChanges<EntryFrontmatter> {
  switch (change.field) {
    case "type": {
      if (isSystemType(old.type)) {
        throw invalid(`a ${old.type} entry's type cannot be changed`);
      }
      if (!vault.types.some((t) => t.key === change.type)) {
        throw invalid(`types.yaml has no type "${change.type}"`);
      }
      return { type: change.type };
    }
    case "project": {
      const slug = change.project;
      if (slug !== null && !vault.projects.some((p) => p.slug === slug && p.archived !== true)) {
        throw invalid(`there is no open project "${slug}"`);
      }
      return { project: slug };
    }
    case "due": {
      if (!typeHasDue(vault, old.type)) throw invalid(`a ${old.type} has no due date`);
      return { due: change.due };
    }
    case "occurred":
      return { occurred: newOccurred(old.occurred, change.when, now) };
  }
}

/**
 * Changes one field of the entry at `path`. Throws `VAULT_FILE_NOT_FOUND` if it is gone,
 * `VAULT_FILE_INVALID` if it does not parse and `VAULT_DATA_INVALID` if the vault does not
 * allow the value. Owner and due stay when the new type has no use for them (ADR-0024
 * addendum): Problems shows them, and changing back loses nothing. With `expected`, throws
 * `VAULT_FILE_CHANGED` unless the file still has that hash (undo copied it first).
 */
export async function changeEntry(
  vault: CaptureVault,
  path: string,
  change: EntryChange,
  now: Date = new Date(),
  expected?: string,
): Promise<Changed> {
  const old = await readOrThrow(vault.vault, path);
  if (expected !== undefined && old.hash !== expected) {
    throw new NgzError("VAULT_FILE_CHANGED", `${old.path} changed on disk since it was read`);
  }
  const set = fieldFor(vault, old.data, change, now);
  const [key, value] = Object.entries(set)[0] as [keyof EntryFrontmatter, unknown];
  if ((value ?? undefined) === old.data[key]) {
    return { path: old.path, entry: old.data, changed: false, hash: old.hash };
  }
  const saved = await updateEntry(
    vault.vault,
    { path: old.path, hash: old.hash },
    { set: { ...set, edited: occurredTimestamp({ date: localDate(now) }, now) } },
  );
  return { path: saved.path, entry: saved.data, changed: true, hash: saved.hash };
}

/**
 * Saves a `resolution` entry that resolves the loop at `path` (ADR-0024 §6), in the loop's
 * project, with `text` as its body. `isOpen` says whether no entry resolves the id yet; the
 * index knows. Throws `VAULT_FILE_NOT_FOUND` if the loop is gone and `VAULT_DATA_INVALID`
 * if it is not an open loop.
 */
export async function resolveEntry(
  vault: CaptureVault,
  path: string,
  text: string,
  isOpen: (id: string) => boolean,
  now: Date = new Date(),
): Promise<{ path: string; entry: EntryFrontmatter; hash: string | null }> {
  const body = text.trim();
  if (body === "") throw invalid("there is no text to save");
  const loop = (await readOrThrow(vault.vault, path)).data;
  if (!typeIsLoop(vault, loop.type)) throw invalid(`a ${loop.type} is not an open loop`);
  if (!isOpen(loop.id)) throw invalid(`${path} is already resolved`);
  const created = occurredTimestamp({ date: localDate(now) }, now);
  const entry: EntryFrontmatter = {
    v: 1,
    id: ulid(now.getTime()),
    type: "resolution",
    project: loop.project,
    occurred: created,
    created,
    resolves: loop.id,
    source: "typed",
    parse: { by: "user", reviewed: true },
  };
  const saved = await createNamed(vault.vault, entry, `${body}\n`, now.getTime());
  return { path: saved.path, entry: saved.data, hash: saved.hash };
}

/**
 * Saves a `status` entry that sets the project's status (ADR-0025 §3), with `text` as its
 * body. Throws `VAULT_FILE_NOT_FOUND` if the vault has no such project.
 */
export async function setProjectStatus(
  vault: CaptureVault,
  project: string,
  status: ProjectStatus,
  text: string,
  now: Date = new Date(),
): Promise<{ path: string; entry: EntryFrontmatter; hash: string | null }> {
  const body = text.trim();
  if (body === "") throw invalid("there is no text to save");
  if (!vault.projects.some((p) => p.slug === project)) {
    throw new NgzError("VAULT_FILE_NOT_FOUND", `no project ${project} in the vault`);
  }
  const created = occurredTimestamp({ date: localDate(now) }, now);
  const entry: EntryFrontmatter = {
    v: 1,
    id: ulid(now.getTime()),
    type: "status",
    project,
    status,
    occurred: created,
    created,
    source: "typed",
    parse: { by: "user", reviewed: true },
  };
  const saved = await createNamed(vault.vault, entry, `${body}\n`, now.getTime());
  return { path: saved.path, entry: saved.data, hash: saved.hash };
}

function localDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
