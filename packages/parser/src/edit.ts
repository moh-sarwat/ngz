// Editing a saved entry from the capture input (ADR-0023 §4): `↑` brings the newest entry
// back as text with its tokens rebuilt, and `Enter` saves that text over the same file. The
// id, `created`, `source` and file name stay (the name is cosmetic, VAULT_FORMAT §3); keys
// NGZ does not know are kept. Saving an edit confirms every field (ADR-0023 addendum).
import {
  type CaptureHint,
  type CaptureWarning,
  type EntryFrontmatter,
  NgzError,
  SYSTEM_TYPES,
} from "@ngz/contracts";
import { addPeople, type FieldChanges, type MarkdownFile, readEntry, updateEntry } from "@ngz/core";
import { type CaptureVault, captureHints, FALLBACK_TYPE } from "./capture.js";
import { type LocalDate, occurredTimestamp } from "./dates.js";
import { removeUsed } from "./tokens.js";

/** An entry read for editing: the text to put in the input, and the stamp to save against. */
export interface EntryForEdit {
  readonly path: string;
  /** The hash of the file as read; saving refuses a file that changed since. */
  readonly hash: string | null;
  readonly entry: EntryFrontmatter;
  /** The body with the entry's fields written back as tokens. */
  readonly text: string;
}

/** The `^` written for `occurred`, or undefined when it is just `created` (nothing was said). */
function rebuiltWhen(entry: EntryFrontmatter): LocalDate | undefined {
  if (entry.occurred === entry.created) return undefined;
  // The date and clock time as written, in the entry's own offset (as the file name).
  const date = entry.occurred.slice(0, 10);
  const time = entry.occurred.slice(11, 16);
  if (date === entry.created.slice(0, 10) && time === entry.created.slice(11, 16)) {
    return undefined;
  }
  return time === entry.created.slice(11, 16) ? { date } : { date, time };
}

function isSystemType(type: string): boolean {
  return (SYSTEM_TYPES as readonly string[]).includes(type);
}

/**
 * The text that gives this entry back when parsed: the body, then its fields as tokens on
 * the last line (`#project !type @people ^when due: +tags`). People already `@mentioned` in
 * the body are not repeated. A system type (status, resolution) is not written: editing
 * cannot change it, since it comes with fields the capture input does not set.
 */
export function rebuildText(vault: CaptureVault, entry: EntryFrontmatter, body: string): string {
  const text = body.replace(/\s+$/u, "");
  const mentioned = new Set(text === "" ? [] : vault.parse(text).people);
  const tokens: string[] = [];
  if (entry.project !== undefined) tokens.push(`#${entry.project}`);
  if (!isSystemType(entry.type)) tokens.push(`!${entry.type}`);
  for (const handle of entry.people ?? []) {
    if (!mentioned.has(handle)) tokens.push(`@${handle}`);
  }
  const when = rebuiltWhen(entry);
  if (when !== undefined) {
    tokens.push(when.time === undefined ? `^${when.date}` : `^${when.date} ${when.time}`);
  }
  if (entry.due !== undefined) tokens.push(`due:${entry.due}`);
  for (const tag of entry.tags ?? []) tokens.push(`+${tag}`);
  if (tokens.length === 0) return text;
  return text === "" ? tokens.join(" ") : `${text} ${tokens.join(" ")}`;
}

/**
 * Reads an entry to edit. Throws `VAULT_FILE_NOT_FOUND` if it is not there and
 * `VAULT_FILE_INVALID` if it does not parse.
 */
export async function readEntryForEdit(vault: CaptureVault, path: string): Promise<EntryForEdit> {
  const read = await readEntry(vault.vault, path);
  if (!read.ok) {
    // Gone (moved, trashed, synced away) is not the same as broken.
    const code =
      read.problem.code === "FILE_MISSING" ? "VAULT_FILE_NOT_FOUND" : "VAULT_FILE_INVALID";
    throw new NgzError(code, `${read.problem.path}: ${read.problem.message}`);
  }
  const { data, body, hash } = read.file;
  return { path: read.file.path, hash, entry: data, text: rebuildText(vault, data, body) };
}

export interface Edited {
  readonly path: string;
  readonly entry: EntryFrontmatter;
  /** False when the text gave back the entry as it was, so the file was left alone. */
  readonly changed: boolean;
  /** The hash of the file as it is now, for undo. */
  readonly hash: string | null;
  readonly hints: CaptureHint[];
  readonly peopleAdded: string[];
  readonly warnings: CaptureWarning[];
}

/** Lists and absent values are alike: the vault omits empty fields (§2). */
function same(a: unknown, b: unknown): boolean {
  const norm = (v: unknown) => (Array.isArray(v) && v.length === 0 ? undefined : v);
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

/**
 * Saves `input` over the entry at `stamp.path`. Throws `VAULT_FILE_CHANGED` if the file
 * changed since it was read, and `VAULT_FILE_INVALID` if it no longer parses; the file is
 * not touched then. `edited` is set only when a field or the body changes.
 */
export async function editEntry(
  vault: CaptureVault,
  stamp: { readonly path: string; readonly hash: string | null },
  input: string,
  now: Date = new Date(),
): Promise<Edited> {
  const line = input.trim();
  if (line === "") throw new NgzError("VAULT_DATA_INVALID", "there is no text to save");
  const read = await readEntry(vault.vault, stamp.path);
  if (!read.ok) {
    throw new NgzError("VAULT_FILE_INVALID", `${read.problem.path}: ${read.problem.message}`);
  }
  if (read.file.hash !== stamp.hash) {
    throw new NgzError("VAULT_FILE_CHANGED", `${stamp.path} changed on disk since it was read`);
  }
  const old: MarkdownFile<EntryFrontmatter> = read.file;
  const result = vault.parse(line, now);

  // A `^` left as it was rebuilt keeps `occurred` to the second; a new one is read as at
  // capture; none means it happened when it was logged.
  const before = rebuiltWhen(old.data);
  let occurred: string;
  if (same(result.when, before)) occurred = old.data.occurred;
  else if (result.when === undefined) occurred = old.data.created;
  else occurred = occurredTimestamp(result.when, now);

  // An edit cannot make a system type (`!status at risk` typed into a note): it would need
  // fields an edit does not set. The token is not used and stays in the text instead.
  let text = result.text;
  let type = result.type;
  if (!isSystemType(old.data.type) && type !== undefined && isSystemType(type)) {
    text = removeUsed(
      line,
      result.tokens.map((t) => (t.kind === "type" && t.used ? { ...t, used: false } : t)),
    );
    type = undefined;
  }

  const fields: FieldChanges<EntryFrontmatter> = {
    type: isSystemType(old.data.type) ? old.data.type : (type ?? FALLBACK_TYPE),
    project: result.project ?? null,
    occurred,
    people: result.people,
    owner: result.owner ?? null,
    due: result.due ?? null,
    tags: result.tags,
  };
  const body = `${text}\n`;
  const fieldsChanged =
    Object.entries(fields).some(
      ([key, value]) => !same(value ?? undefined, old.data[key as keyof EntryFrontmatter]),
    ) || body.trimEnd() !== old.body.trimEnd();
  const parse = { by: "user", reviewed: true } as const;
  // Saving unchanged text confirms fields not yet reviewed; one already reviewed, or a file
  // written by hand without `parse`, is left alone.
  const parseChanged = old.data.parse?.reviewed === false;

  if (!fieldsChanged && !parseChanged) {
    return {
      path: old.path,
      entry: old.data,
      changed: false,
      hash: old.hash,
      hints: captureHints(result, vault.dueTypes),
      peopleAdded: [],
      warnings: [],
    };
  }
  const set: FieldChanges<EntryFrontmatter> = fieldsChanged
    ? { ...fields, edited: occurredTimestamp({ date: localDate(now) }, now), parse }
    : { parse };
  const saved = await updateEntry(
    vault.vault,
    { path: old.path, hash: old.hash },
    fieldsChanged ? { set, body } : { set },
  );

  const warnings: CaptureWarning[] = [];
  let peopleAdded: string[] = [];
  const fresh = result.people.filter((h) => !vault.knownPeople.has(h));
  if (fresh.length > 0) {
    try {
      peopleAdded = await addPeople(vault.vault, fresh);
    } catch (error) {
      warnings.push({
        code: "PEOPLE_NOT_SAVED",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return {
    path: saved.path,
    entry: saved.data,
    changed: true,
    hash: saved.hash,
    hints: captureHints(result, vault.dueTypes),
    peopleAdded,
    warnings,
  };
}

function localDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
