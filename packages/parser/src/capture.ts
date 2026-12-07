// Saving one typed line (docs/SPEC.md "Capture & parsing"), shared by `ngz add` and the app:
// parse it with tokens and rules (no AI), save it as an entry, then add new @people to
// people.yaml. The entry is saved first; anything that fails after that comes back as a
// warning, never by losing the entry (hard rule 3). Updating the index is left to the caller:
// the CLI opens it for one save, the app keeps it open.
import {
  type CaptureHint,
  type CapturePreview,
  type CaptureWarning,
  type DueTypeRef,
  type EntryFrontmatter,
  type EntrySource,
  NgzError,
  type Person,
  type Problem,
  type ProjectFrontmatter,
  resolveVaultConfig,
  type TypeDef,
  type VaultFormat,
} from "@ngz/contracts";
import {
  addPeople,
  createEntry,
  readPeople,
  readProjects,
  readTypes,
  readVaultConfig,
} from "@ngz/core";
import { ulid } from "ulid";
import { type DateLocale, occurredTimestamp } from "./dates.js";
import { createParser, type ParseResult } from "./pipeline.js";

/** The type saved when nothing typed or found gives one, with the AI off (ADR-0013). */
export const FALLBACK_TYPE = "note";

/** What saving needs from the vault, read once and reused for every line. */
export interface CaptureVault {
  readonly vault: string;
  readonly parse: (input: string, now?: Date) => ParseResult;
  /** Types with a due date, for the hint on a `due:` that was not used. */
  readonly dueTypes: readonly DueTypeRef[];
  /** Handles already in people.yaml. */
  readonly knownPeople: ReadonlySet<string>;
  /** Each project's name by slug, for the preview's chips. */
  readonly projectNames: ReadonlyMap<string, string>;
  /** Each type's labels by key, for the preview's chips. System types are not listed. */
  readonly typeLabels: ReadonlyMap<string, { readonly label: string; readonly label_ar: string }>;
  /** Found while reading, e.g. people.yaml did not parse. */
  readonly warnings: readonly CaptureWarning[];
  /** Shortcut remaps from ngz.yaml (`{action-id: keys}`), for the app's shortcut registry. */
  readonly shortcuts: Readonly<Record<string, string>>;
  /** types.yaml as read, in its order; for `t`, `x` and `d` in lists (ADR-0024). */
  readonly types: readonly TypeDef[];
  /** Every project file's frontmatter, archived ones included. */
  readonly projects: readonly ProjectFrontmatter[];
  /** people.yaml as read; empty when it could not be read. For suggestions after `@`. */
  readonly people: readonly Person[];
  /** ngz.yaml's date order and week start, for reading dates outside a line (`d`). */
  readonly dateLocale: DateLocale;
  /** The vault's format (ngz.yaml `format`): a new project file gets the `v` that goes with it. */
  readonly format: VaultFormat;
}

/**
 * Reads ngz.yaml, types.yaml, people.yaml and the projects. Throws `VAULT_FILE_INVALID`
 * when ngz.yaml or types.yaml cannot be used, since nothing can be saved safely without them.
 */
export async function loadCaptureVault(vault: string): Promise<CaptureVault> {
  const [config, types, people, projects] = await Promise.all([
    readVaultConfig(vault),
    readTypes(vault),
    readPeople(vault),
    readProjects(vault),
  ]);
  if (!config.ok) throw cannotSave(config.problem);
  if (!types.ok) throw cannotSave(types.problem);
  const listed = people.ok ? people.file.data : [];
  const settings = resolveVaultConfig(config.file.data);
  const projectData = projects.projects.map((p) => p.data);
  return {
    vault,
    parse: createParser({
      projects: projectData,
      types: types.file.data,
      people: listed,
      locale: settings.locale,
    }),
    dueTypes: types.file.data
      .filter((t) => t.fields?.includes("due"))
      .map((t) => ({ key: t.key, letter: t.letter })),
    knownPeople: new Set(listed.map((p) => p.handle)),
    projectNames: new Map(projectData.map((p) => [p.slug, p.name])),
    typeLabels: new Map(
      types.file.data.map((t) => [t.key, { label: t.label, label_ar: t.label_ar }]),
    ),
    warnings: people.ok ? [] : [{ code: "PEOPLE_UNREADABLE", problem: people.problem }],
    shortcuts: settings.shortcuts,
    types: types.file.data,
    projects: projectData,
    people: listed,
    dateLocale: settings.locale,
    format: settings.format,
  };
}

export interface CaptureOptions {
  /** How the line came in: `cli` from `ngz add`, `typed` from the app's capture box. */
  readonly source: EntrySource;
  readonly now?: Date | undefined;
}

export interface Captured {
  /** Where the entry was saved, from the vault root with `/` separators. */
  readonly path: string;
  readonly entry: EntryFrontmatter;
  readonly parse: ParseResult;
  readonly hints: CaptureHint[];
  /** Handles added to people.yaml. */
  readonly peopleAdded: string[];
  /** What went wrong after the save (the vault's own warnings are on `CaptureVault`). */
  readonly warnings: CaptureWarning[];
}

/** Saves one line. Throws only if the entry itself could not be saved. */
export async function captureEntry(
  vault: CaptureVault,
  input: string,
  options: CaptureOptions,
): Promise<Captured> {
  const line = input.trim();
  if (line === "") throw new NgzError("VAULT_DATA_INVALID", "there is no text to save");
  const now = options.now ?? new Date();
  const result = vault.parse(line, now);

  const created = occurredTimestamp({ date: localDate(now) }, now);
  const entry: EntryFrontmatter = {
    v: 1,
    id: ulid(now.getTime()),
    type: result.type ?? FALLBACK_TYPE,
    project: result.project,
    occurred: result.when === undefined ? created : occurredTimestamp(result.when, now),
    created,
    people: result.people,
    owner: result.owner,
    due: result.due,
    status: result.status,
    tags: result.tags,
    source: options.source,
    // Reviewed only when every field set was typed as a token, the type included.
    parse: { by: result.by, reviewed: result.by === "tokens" && result.type !== undefined },
  };
  const saved = await createNamed(vault.vault, entry, `${result.text}\n`, now.getTime());

  const warnings: CaptureWarning[] = [];
  let peopleAdded: string[] = [];
  const fresh = result.people.filter((h) => !vault.knownPeople.has(h));
  if (fresh.length > 0) {
    try {
      peopleAdded = await addPeople(vault.vault, fresh);
    } catch (error) {
      warnings.push({ code: "PEOPLE_NOT_SAVED", message: message(error) });
    }
  }
  return {
    path: saved.path,
    entry: saved.data,
    parse: result,
    hints: captureHints(result, vault.dueTypes),
    peopleAdded,
    warnings,
  };
}

/**
 * What saving `input` would do, without saving it (ADR-0023): the fields, the hints, and the
 * name after a `#` to offer as a new project. Text with nothing but spaces gives no fields.
 */
export function previewEntry(vault: CaptureVault, input: string, now?: Date): CapturePreview {
  if (input.trim() === "") return { people: [], tags: [], hints: [] };
  const result = vault.parse(input.trim(), now);
  const preview: CapturePreview = {
    people: result.people,
    tags: result.tags,
    hints: captureHints(result, vault.dueTypes),
  };
  const by = (field: "project" | "type" | "when" | "due") => result.sources[field] ?? "tokens";
  if (result.project !== undefined) {
    const name = vault.projectNames.get(result.project) ?? result.project;
    preview.project = { slug: result.project, name, by: by("project") };
  }
  if (result.type !== undefined) {
    const labels = vault.typeLabels.get(result.type);
    preview.type = {
      key: result.type,
      label: labels?.label ?? result.type,
      labelAr: labels?.label_ar ?? result.type,
      by: by("type"),
    };
  }
  if (result.when !== undefined) {
    const { date, time } = result.when;
    preview.when = { value: time === undefined ? date : `${date}T${time}`, by: by("when") };
  }
  if (result.due !== undefined) preview.due = { value: result.due, by: by("due") };
  if (result.status !== undefined) preview.status = result.status;
  if (result.project === undefined) {
    const unknown = result.tokens.find(
      (t) => t.kind === "project" && t.value === undefined && t.ambiguous !== true,
    );
    if (unknown !== undefined) preview.newProject = unknown.raw.slice(1);
  }
  return preview;
}

/** Tries this many ids, a millisecond apart, before giving up on a free file name. */
const NAME_TRIES = 10;

/**
 * Saves a new entry. The file name holds the id's first 10 characters, which are its time in
 * milliseconds, so two saves in one millisecond (a script, or quick capture and the window at
 * once) would name the same file. Then the id is made again a millisecond later; nothing
 * else changes, and an existing file is never replaced.
 */
export async function createNamed(
  vault: string,
  entry: EntryFrontmatter,
  body: string,
  ms: number,
): ReturnType<typeof createEntry> {
  for (let i = 1; ; i++) {
    try {
      return await createEntry(vault, entry, body);
    } catch (error) {
      const taken = error instanceof NgzError && error.code === "VAULT_FILE_EXISTS";
      if (!taken || i >= NAME_TRIES) throw error;
      entry = { ...entry, id: ulid(ms + i) };
    }
  }
}

/** What the user may want to fix: names not known, a near miss, a type left to the default. */
export function captureHints(result: ParseResult, dueTypes: readonly DueTypeRef[]): CaptureHint[] {
  const hints: CaptureHint[] = [];
  for (const token of result.tokens) {
    if (token.used) continue;
    const raw = token.raw;
    if (token.kind === "project" && token.value === undefined) {
      hints.push({ code: "PROJECT_NOT_MATCHED", raw });
    } else if (token.kind === "type" && token.value === undefined) {
      hints.push({ code: "TYPE_NOT_MATCHED", raw });
    } else if (token.kind === "type" && token.value === "status" && result.type !== "status") {
      hints.push({ code: "STATUS_NOT_READ", raw });
    } else if (token.kind === "type" && token.value === "resolution") {
      hints.push({ code: "RESOLUTION_TYPED", raw });
    } else if ((token.kind === "when" || token.kind === "due") && token.date === undefined) {
      hints.push({ code: "DATE_UNREADABLE", raw });
    } else if (token.kind === "due") {
      // A readable `due:` not used: a second one, or a type without a due date (ADR-0016).
      if (result.due !== undefined) hints.push({ code: "DUE_SECOND", raw });
      else if (result.type === undefined) {
        hints.push({ code: "DUE_NO_TYPE", raw, dueTypes: [...dueTypes] });
      } else {
        hints.push({ code: "DUE_NOT_ON_TYPE", raw, type: result.type, dueTypes: [...dueTypes] });
      }
    }
  }
  if (result.suggestion !== undefined) {
    hints.push({ code: "PROJECT_SUGGESTED", project: result.suggestion });
  }
  if (result.type === undefined) hints.push({ code: "TYPE_DEFAULTED", type: FALLBACK_TYPE });
  return hints;
}

function cannotSave(problem: Problem): NgzError {
  return new NgzError(
    "VAULT_FILE_INVALID",
    `${problem.path}: ${problem.message}; nothing was saved`,
  );
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function localDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
