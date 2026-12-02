// Creates and edits entry and project files (docs/VAULT_FORMAT.md §2–§4) following
// ADR-0005: a save refuses if the file changed since it was read, every write goes to a
// temp file in .ngz/tmp/ and is renamed into place, and a create never replaces a file.
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, link, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  ENTRY_KEY_ORDER,
  EntryFrontmatter,
  NgzError,
  PROJECT_KEY_ORDER,
  ProjectFrontmatter,
  TypeKey,
} from "@ngz/contracts";
import { Document, isCollection, isNode, isScalar, parseDocument } from "yaml";
import type { z } from "zod";
import { describeIssues, hashBytes, readText } from "./file-io.js";
import { normaliseText, splitFrontmatter } from "./frontmatter.js";
import type { MarkdownFile } from "./read.js";
import { resolveInVault, type VaultPath } from "./vault-path.js";

/**
 * Changes to apply to a file's frontmatter. A value sets the key; `null`, `undefined`, `""`
 * or `[]` removes it (§2: empty fields are omitted). Keys not named are left as they are.
 */
export type FieldChanges<T> = { [K in keyof T]?: T[K] | null };

export interface FileChange<T> {
  set?: FieldChanges<T>;
  /** The new Markdown body; omit to keep the current one. */
  body?: string;
}

/** What a save needs from an earlier read: where the file is and the hash NGZ read. */
export interface ReadStamp {
  path: string;
  hash: string | null;
}

interface FileKind<S extends z.ZodType> {
  schema: S;
  /** Known keys in the order new ones are appended (§2). */
  keyOrder: readonly string[];
  /** Keys a plain edit may not change: identity, or tied to the file name. */
  fixedKeys: readonly string[];
}

const ENTRY: FileKind<typeof EntryFrontmatter> = {
  schema: EntryFrontmatter,
  keyOrder: ENTRY_KEY_ORDER,
  fixedKeys: ["id"],
};

const PROJECT: FileKind<typeof ProjectFrontmatter> = {
  schema: ProjectFrontmatter,
  keyOrder: PROJECT_KEY_ORDER,
  // Changing a slug renames the file and every entry's `project`: `ngz project rename` (§4).
  fixedKeys: ["slug"],
};

/** No line folding (long alias lists stay on one line); `[sara]`, not `[ sara ]`. */
const YAML_OUT = { lineWidth: 0, flowCollectionPadding: false } as const;

/** Codes `link` gives on file systems without hard links (FAT, exFAT, some network drives). */
const NO_HARD_LINKS = new Set(["EPERM", "ENOTSUP", "ENOSYS", "EXDEV"]);

/**
 * The path a new entry is saved at: `entries/YYYY/MM/YYYY-MM-DDTHHmm_<type>_<id10>.md`,
 * using the clock time as written in `occurred`, in its own offset (ADR-0005 §4).
 */
export function entryPath(entry: Pick<EntryFrontmatter, "id" | "type" | "occurred">): string {
  const o = entry.occurred;
  const stamp = `${o.slice(0, 10)}T${o.slice(11, 13)}${o.slice(14, 16)}`;
  return `entries/${o.slice(0, 4)}/${o.slice(5, 7)}/${stamp}_${entry.type}_${entry.id.slice(0, 10)}.md`;
}

/** Saves a new entry. Throws `VAULT_FILE_EXISTS` rather than replace a file. */
export async function createEntry(
  vault: string,
  data: EntryFrontmatter,
  body: string,
): Promise<MarkdownFile<EntryFrontmatter>> {
  const checked = check(ENTRY.schema, data, "new entry");
  if (!TypeKey.safeParse(checked.type).success) {
    throw new NgzError(
      "VAULT_DATA_INVALID",
      `type "${checked.type}" cannot be used in a file name`,
    );
  }
  return createMarkdown(vault, ENTRY, entryPath(checked), checked, body);
}

/** Edits an entry read earlier. Throws `VAULT_FILE_CHANGED` if it changed since. */
export function updateEntry(
  vault: string,
  file: ReadStamp,
  change: FileChange<EntryFrontmatter>,
): Promise<MarkdownFile<EntryFrontmatter>> {
  return updateMarkdown(vault, ENTRY, file, change);
}

/** Saves a new project at `projects/<slug>.md`. Throws `VAULT_FILE_EXISTS` if taken. */
export async function createProject(
  vault: string,
  data: ProjectFrontmatter,
  body: string,
): Promise<MarkdownFile<ProjectFrontmatter>> {
  const checked = check(PROJECT.schema, data, "new project");
  return createMarkdown(vault, PROJECT, `projects/${checked.slug}.md`, checked, body);
}

/** Edits a project read earlier. Throws `VAULT_FILE_CHANGED` if it changed since. */
export function updateProject(
  vault: string,
  file: ReadStamp,
  change: FileChange<ProjectFrontmatter>,
): Promise<MarkdownFile<ProjectFrontmatter>> {
  return updateMarkdown(vault, PROJECT, file, change);
}

function check<S extends z.ZodType>(schema: S, value: unknown, label: string): z.infer<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new NgzError("VAULT_DATA_INVALID", `${label}: ${describeIssues(result.error)}`);
  }
  return result.data;
}

function isEmpty(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
  );
}

/** Known keys in table order, then unknown keys in the order given (stable sort). */
function inKeyOrder(keys: string[], keyOrder: readonly string[]): string[] {
  const rank = (key: string) => {
    const i = keyOrder.indexOf(key);
    return i === -1 ? keyOrder.length : i;
  };
  return [...keys].sort((a, b) => rank(a) - rank(b));
}

function render(doc: Document, body: string): string {
  return `---\n${doc.toString(YAML_OUT)}---\n${body}`;
}

async function createMarkdown<S extends z.ZodType>(
  vault: string,
  kind: FileKind<S>,
  path: string,
  data: z.infer<S>,
  rawBody: string,
): Promise<MarkdownFile<z.infer<S>>> {
  const target = resolveInVault(vault, path);
  const fields = data as Record<string, unknown>;
  const doc = new Document({});
  const keys = Object.keys(fields).filter((key) => !isEmpty(fields[key]));
  for (const key of inKeyOrder(keys, kind.keyOrder)) {
    doc.set(key, doc.createNode(fields[key], { flow: true }));
  }
  const body = normaliseText(rawBody);
  const text = render(doc, body);
  const saved = verifyReadsBack(text, kind, target.rel, body);
  await writeAtomic(vault, target, text, "create");
  return { path: target.rel, data: saved, body, hash: hashBytes(Buffer.from(text, "utf8")) };
}

async function updateMarkdown<S extends z.ZodType>(
  vault: string,
  kind: FileKind<S>,
  file: ReadStamp,
  change: FileChange<z.infer<S>>,
): Promise<MarkdownFile<z.infer<S>>> {
  const target = resolveInVault(vault, file.path);
  const current = await readText(target.abs, target.rel);
  if (current === null || current.hash !== file.hash) {
    throw new NgzError("VAULT_FILE_CHANGED", `${target.rel} changed on disk since it was read`);
  }
  const split = splitFrontmatter(current.text);
  const doc = split === null ? null : parseDocument(split.yaml);
  if (split === null || doc === null || doc.errors.length > 0) {
    throw new NgzError("VAULT_FILE_INVALID", `${target.rel} does not parse; it is not rewritten`);
  }
  if (!kind.schema.safeParse(doc.toJS()).success) {
    throw new NgzError(
      "VAULT_FILE_INVALID",
      `${target.rel} breaks the format; it is not rewritten`,
    );
  }

  applyChanges(doc, kind, (change.set ?? {}) as Record<string, unknown>, target.rel);
  const data = check(kind.schema, doc.toJS(), target.rel);
  const body = change.body === undefined ? split.body : normaliseText(change.body);
  const text = render(doc, body);
  // Nothing to save: leave the file (and its bytes, for sync tools) alone.
  if (text === normaliseText(current.text)) {
    return { path: target.rel, data, body, hash: current.hash };
  }
  const saved = verifyReadsBack(text, kind, target.rel, body);
  await writeAtomic(vault, target, text, "replace");
  return { path: target.rel, data: saved, body, hash: hashBytes(Buffer.from(text, "utf8")) };
}

/**
 * Edits the YAML document in place so unknown keys, key order and comments survive.
 * An existing key keeps its position; new keys are appended in table order (§2).
 */
function applyChanges<S extends z.ZodType>(
  doc: Document,
  kind: FileKind<S>,
  set: Record<string, unknown>,
  rel: string,
): void {
  const added: string[] = [];
  for (const [key, value] of Object.entries(set)) {
    if (kind.fixedKeys.includes(key) && !isDeepStrictEqual(doc.get(key), value)) {
      throw new NgzError("VAULT_DATA_INVALID", `${rel}: ${key} cannot be changed by an edit`);
    }
    if (isEmpty(value)) {
      doc.delete(key);
      continue;
    }
    const old = doc.get(key, true);
    if (old === undefined) {
      added.push(key);
    } else if (isScalar(old) && (typeof value !== "object" || value === null)) {
      old.value = value; // keeps the scalar's quoting style and comments
    } else {
      const node = doc.createNode(value, { flow: isCollection(old) ? Boolean(old.flow) : true });
      if (isNode(old)) {
        if (old.comment != null) node.comment = old.comment;
        if (old.commentBefore != null) node.commentBefore = old.commentBefore;
      }
      doc.set(key, node);
    }
  }
  for (const key of inKeyOrder(added, kind.keyOrder)) {
    doc.set(key, doc.createNode(set[key], { flow: true }));
  }
}

/**
 * Parses the text about to be written and checks it gives back the same data and body.
 * Guards against a serialisation bug turning a save into data loss.
 */
function verifyReadsBack<S extends z.ZodType>(
  text: string,
  kind: FileKind<S>,
  rel: string,
  body: string,
): z.infer<S> {
  const split = splitFrontmatter(text);
  const doc = split === null ? null : parseDocument(split.yaml);
  const parsed = doc === null || doc.errors.length > 0 ? null : kind.schema.safeParse(doc.toJS());
  if (split === null || !parsed?.success || split.body !== body) {
    throw new NgzError("VAULT_WRITE_FAILED", `${rel}: the new content did not read back`);
  }
  return parsed.data;
}

/**
 * Writes `text` to a temp file in .ngz/tmp/ and moves it into place in one step, so a crash
 * leaves the old file or the new one, never half of each. `create` never replaces a file.
 */
async function writeAtomic(
  vault: string,
  target: VaultPath,
  text: string,
  mode: "create" | "replace",
): Promise<void> {
  const tmpDir = resolveInVault(vault, ".ngz/tmp").abs;
  const tmp = join(tmpDir, `${randomUUID()}.tmp`);
  try {
    await mkdir(tmpDir, { recursive: true });
    await mkdir(dirname(target.abs), { recursive: true });
    await writeFile(tmp, text, { encoding: "utf8", flush: true });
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
