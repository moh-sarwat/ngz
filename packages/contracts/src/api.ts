// Every call the UI can make to the main process, and every event the main process can send,
// each defined once as zod schemas (docs/SPEC.md §3). The main process validates inputs, the
// renderer validates outputs and event payloads, so both ends check what crosses the bridge.
import { z } from "zod";
import { UiLanguage } from "./app-settings.js";
import { BackupStatus } from "./backup-status.js";
import {
  CaptureHint,
  CapturePreview,
  CaptureWarning,
  EntryChange,
  EntryForEdit,
  EntryPath,
  ProjectChoice,
  ReadDate,
  TodayEntry,
  TodayGroup,
  TypeChoice,
  UndoneAction,
  Vocabulary,
} from "./capture.js";
import { EntryFrontmatter, ProjectStatus } from "./entry.js";
import { NgzErrorCode, Problem } from "./errors.js";
import { Handle, Slug } from "./primitives.js";
import { ProjectFrontmatter } from "./project.js";
import { ProjectListItem, ProjectView } from "./project-view.js";
import { VaultCreateResult, VaultOpenResult, VaultStatus } from "./vault-status.js";

/** The title of the system folder dialog, translated by the UI. */
const DialogTitle = z.string().trim().min(1).max(200);

/** The calls. Names are `area.verb`; inputs are always objects so fields can be added later. */
export const apiCalls = {
  /**
   * The app's own settings, kept in its settings folder, never in the vault. `language` is
   * the one to show now: `NGZ_LANGUAGE` if set, else the saved choice, else the OS language.
   */
  "settings.get": {
    input: z.strictObject({}),
    output: z.strictObject({ language: UiLanguage }),
  },
  /** Saves the user's choices; fields left out keep their value. Returns the settings now. */
  "settings.set": {
    input: z.strictObject({ language: UiLanguage.optional() }),
    output: z.strictObject({ language: UiLanguage }),
  },
  /**
   * Shortcut remaps from the open vault's ngz.yaml, as written (`{action-id: keys}`). Empty
   * when no vault is open. The UI resolves them against the registry (ADR-0021); a
   * `vault.changed` event naming `ngz.yaml` means they may have changed. `quickCapture` says
   * whether the quick-capture key works from other apps: `taken` when the system or another
   * app holds it (ADR-0029).
   */
  "shortcuts.get": {
    input: z.strictObject({}),
    output: z.strictObject({
      remaps: z.record(z.string(), z.string()),
      quickCapture: z.enum(["on", "taken"]),
    }),
  },
  /** Whether the open vault is backed up with Git (ADR-0032). */
  "backup.status": {
    input: z.strictObject({}),
    output: BackupStatus,
  },
  /**
   * Turns Git backup on or off for the open vault, remembered on this computer. Turning it on
   * sets the repository up and commits at once. It fails with `GIT_NOT_FOUND`,
   * `GIT_NESTED_REPO`, `GIT_FAILED` or `VAULT_NOT_OPEN`, and backup stays off.
   */
  "backup.set": {
    input: z.strictObject({ on: z.boolean() }),
    output: BackupStatus,
  },
  /** Hides the quick-capture window (ADR-0029): after a save, or `Esc`. */
  "quick.close": {
    input: z.strictObject({}),
    output: z.strictObject({}),
  },
  /** Fits the quick-capture window's height to its content, in CSS pixels. */
  "quick.fit": {
    input: z.strictObject({ height: z.number().int().min(1).max(4000) }),
    output: z.strictObject({}),
  },
  /**
   * Quits NGZ (`Mod+Q`, ADR-0029). Closing the main window only hides NGZ in the tray, so
   * this is how the keyboard ends the app.
   */
  "app.quit": {
    input: z.strictObject({}),
    output: z.strictObject({}),
  },
  /** Facts about the running app, for the About screen and support. */
  "app.info": {
    input: z.strictObject({}),
    output: z.strictObject({
      /** The app's version, e.g. `0.1.0`. */
      version: z.string().min(1),
      /** `process.platform` of the main process: `win32`, `darwin` or `linux`. */
      platform: z.string().min(1),
      /** What the start-up check found about SQLite. */
      sqlite: z.strictObject({ version: z.string().min(1), fts5: z.boolean() }),
    }),
  },
  /** Which vault is open, if any (ADR-0022). */
  "vault.status": {
    input: z.strictObject({}),
    output: VaultStatus,
  },
  /**
   * Shows the system folder dialog and opens the vault chosen there, which the app then
   * remembers. A folder that is not a vault is reported, not changed. If it cannot be opened
   * (e.g. a broken ngz.yaml) the call fails and the vault open before stays open.
   */
  "vault.open": {
    input: z.strictObject({ dialogTitle: DialogTitle }),
    output: VaultOpenResult,
  },
  /**
   * Makes a new vault and opens it. `pick` shows the system folder dialog; `last-picked`
   * uses the folder chosen in the last dialog (after `vault.open` said `not-a-vault`). The
   * folder must be empty: `VAULT_FOLDER_NOT_EMPTY`, or `VAULT_FILE_EXISTS` for a vault.
   */
  "vault.create": {
    input: z.strictObject({
      folder: z.enum(["pick", "last-picked"]),
      dialogTitle: DialogTitle,
    }),
    output: VaultCreateResult,
  },
  /**
   * Adds a project, as `ngz project add` does (ADR-0015). `VAULT_FILE_EXISTS` if the slug is
   * taken. A `#slug` typed in the next capture finds it.
   */
  "project.add": {
    input: z.strictObject({
      slug: Slug,
      name: z.string().trim().min(1),
      aliases: z.array(z.string().trim().min(1)).optional(),
    }),
    output: z.strictObject({
      /** Where the project was saved, from the vault root with `/` separators. */
      path: z.string().min(1),
      project: ProjectFrontmatter,
    }),
  },
  /**
   * The projects `g p` offers (ADR-0025 §1): those not archived, the one with the newest
   * logged entry first, then those with no entries by name. With `includeArchived` (the
   * palette, ADR-0028 §4) the archived ones follow, in the same order, marked `archived`.
   */
  "project.list": {
    input: z.strictObject({ includeArchived: z.boolean().optional() }),
    output: z.strictObject({ projects: z.array(ProjectListItem) }),
  },
  /**
   * One project's status card and timeline (ADR-0025 §2). `VAULT_FILE_NOT_FOUND` when the
   * vault has no such project file.
   */
  "project.view": {
    input: z.strictObject({ slug: Slug }),
    output: ProjectView,
  },
  /**
   * Every entry in the vault for the timeline (`g t`, ADR-0026), the Inbox's too, newest
   * first by when it happened; ties by path. The screen orders them by when logged itself.
   */
  "timeline.view": {
    input: z.strictObject({}),
    output: z.strictObject({ entries: z.array(TodayEntry) }),
  },
  /**
   * Search (`/`, ADR-0028): entries whose text has every word of `query` at the start of a
   * word, Arabic folded (ADR-0008), newest first by when they happened; at most 1000.
   * `total` counts every match; `unreadable`, the entry files that match but could not be
   * parsed (on the Problems list). A query with no words finds nothing.
   */
  "search.run": {
    input: z.strictObject({ query: z.string().max(500) }),
    output: z.strictObject({
      entries: z.array(TodayEntry),
      total: z.number().int().nonnegative(),
      unreadable: z.number().int().nonnegative(),
    }),
  },
  /**
   * What the top bar shows while there is something (ADR-0028 §2, §3): how many entries
   * wait in the Inbox, and how many Problems the vault has. Read again on `vault.changed`.
   */
  "vault.counts": {
    input: z.strictObject({}),
    output: z.strictObject({
      inbox: z.number().int().nonnegative(),
      problems: z.number().int().nonnegative(),
    }),
  },
  /**
   * The Inbox (`g i`, ADR-0028 §2): entries with no project, newest first by when they
   * happened; ties by path. `p` gives one a project, and it leaves the Inbox.
   */
  "inbox.view": {
    input: z.strictObject({}),
    output: z.strictObject({ entries: z.array(TodayEntry) }),
  },
  /**
   * Problems (`g x`, ADR-0028 §3): what `ngz doctor` prints, by path then code. NGZ never
   * rewrites these files; the user fixes them by hand.
   */
  "problems.list": {
    input: z.strictObject({}),
    output: z.strictObject({ problems: z.array(Problem) }),
  },
  /**
   * Shows a Problem's file in the system file manager (`o`, ADR-0028 addendum); a missing
   * file shows the vault's folder. Only paths on the Problems list are shown:
   * `VAULT_FILE_NOT_FOUND` for any other.
   */
  "problems.reveal": {
    input: z.strictObject({ path: z.string().min(1).max(1000) }),
    output: z.strictObject({}),
  },
  /**
   * Sets a project's status: `s` on the project screen (ADR-0025 §3). Saves a new `status`
   * entry in the project with `text` as its body. `VAULT_FILE_NOT_FOUND` when the vault has
   * no such project file. `Ctrl/Cmd+Z` takes it back.
   */
  "project.setStatus": {
    input: z.strictObject({
      slug: Slug,
      status: ProjectStatus,
      text: z
        .string()
        .max(100_000)
        .refine((t) => t.trim() !== "", "there is no text to save"),
    }),
    output: z.strictObject({ path: z.string().min(1), entry: EntryFrontmatter }),
  },
  /**
   * Changes a project's name and slug: `r` on the project screen (ADR-0025 §4). A new name
   * only edits the project file. A new slug runs the same rename as `ngz project rename`
   * (ADR-0015): every entry naming the project is rewritten and the old slug kept as an alias.
   * Not in `Ctrl/Cmd+Z`'s history. `VAULT_FILE_NOT_FOUND` when there is no such project,
   * `VAULT_FILE_EXISTS` when the new slug is taken, `VAULT_FILE_INVALID` when an entry file
   * that may name the project does not parse (nothing is changed then).
   */
  "project.rename": {
    input: z.strictObject({
      slug: Slug,
      name: z.string().trim().min(1),
      /** The new slug; leave out, or give `slug`, to keep it. */
      newSlug: Slug.optional(),
    }),
    output: z.strictObject({
      /** Where the project is now, from the vault root with `/` separators. */
      path: z.string().min(1),
      project: ProjectFrontmatter,
      /** How many entry files were rewritten for a new slug; 0 when it was kept. */
      entries: z.number().int().nonnegative(),
    }),
  },
  /**
   * Saves one typed line as an entry, as `ngz add` does: tokens and rules, no AI. The entry
   * is on disk when this returns; hints and warnings never mean it was not saved.
   */
  "entry.capture": {
    input: z.strictObject({
      /** The line as typed. Must hold something besides spaces. */
      text: z.string().refine((t) => t.trim() !== "", "there is no text to save"),
    }),
    output: z.strictObject({
      /** Where the entry was saved, from the vault root with `/` separators. */
      path: z.string().min(1),
      entry: EntryFrontmatter,
      hints: z.array(CaptureHint),
      warnings: z.array(CaptureWarning),
      /** Handles added to people.yaml by this save. */
      peopleAdded: z.array(Handle),
    }),
  },
  /**
   * What `entry.capture` would do with this text, without saving anything (ADR-0023): the
   * chips, the hints and the project to offer. Asked on every keystroke; text with nothing
   * but spaces gives an empty preview.
   */
  "entry.preview": {
    input: z.strictObject({ text: z.string().max(100_000) }),
    output: CapturePreview,
  },
  /**
   * Today's entries, by local time on this computer: those logged today and those that
   * happened today (ADR-0023 addendum). Grouped by project, the project with the newest
   * entry first, the Inbox last; newest logged first in each group.
   */
  "entry.today": {
    input: z.strictObject({}),
    output: z.strictObject({ groups: z.array(TodayGroup) }),
  },
  /**
   * The entry with the latest `created`, wherever it came from, as text to edit (ADR-0023
   * §4). `entry` is absent when the vault has no entries.
   */
  "entry.latest": {
    input: z.strictObject({}),
    output: z.strictObject({ entry: EntryForEdit.optional() }),
  },
  /**
   * One entry, by its path, as text to edit: what `e` on a list item opens (M1.8a, ADR-0024).
   * `VAULT_FILE_NOT_FOUND` if it is gone; `VAULT_FILE_INVALID` if it cannot be read.
   */
  "entry.read": {
    input: z.strictObject({ path: EntryPath }),
    output: z.strictObject({ entry: EntryForEdit }),
  },
  /**
   * Saves text over an entry read with `entry.latest` or `entry.read`, keeping its id, `created`, `source`
   * and file. `VAULT_FILE_CHANGED` if the file changed since it was read: nothing is written.
   * Saving confirms every field. `changed` is false when the text gave back the entry as it
   * was, so the file was left alone.
   */
  "entry.update": {
    input: z.strictObject({
      path: EntryPath,
      hash: z.string().min(1).nullable(),
      text: z.string().refine((t) => t.trim() !== "", "there is no text to save"),
    }),
    output: z.strictObject({
      path: z.string().min(1),
      entry: EntryFrontmatter,
      changed: z.boolean(),
      hints: z.array(CaptureHint),
      warnings: z.array(CaptureWarning),
      peopleAdded: z.array(Handle),
    }),
  },
  /**
   * What `t` and `p` offer (ADR-0024): the types in types.yaml's order, and the projects not
   * archived, by name. Read again when `vault.changed` names types.yaml or a project.
   */
  "entry.choices": {
    input: z.strictObject({}),
    output: z.strictObject({ types: z.array(TypeChoice), projects: z.array(ProjectChoice) }),
  },
  /**
   * What the capture input suggests after `#`, `!` and `@` (M1.7c). Read again when
   * `vault.changed` names types.yaml, people.yaml or a project.
   */
  "entry.vocabulary": {
    input: z.strictObject({}),
    output: Vocabulary,
  },
  /**
   * Reads a date from words, as `^` (`past`) or `due:` (`future`) would, for `d`'s box; asked
   * on every keystroke. A due date has no time. `date` is absent when the words are no date.
   */
  "entry.readDate": {
    input: z.strictObject({ text: z.string().max(200), direction: z.enum(["past", "future"]) }),
    output: z.strictObject({ date: ReadDate.optional() }),
  },
  /**
   * Changes one field of an entry: `t`, `p` or `d` in a list (ADR-0024). The file keeps its
   * name and every other field, and `edited` is set. `changed` is false when the field
   * already had that value, so the file was left alone. `VAULT_FILE_NOT_FOUND` if the entry
   * is gone; `VAULT_DATA_INVALID` for a type or project the vault does not have, a system
   * type on either side, or a due date on a type without one.
   */
  "entry.change": {
    input: z.strictObject({ path: EntryPath, change: EntryChange }),
    output: z.strictObject({
      path: z.string().min(1),
      entry: EntryFrontmatter,
      changed: z.boolean(),
    }),
  },
  /**
   * Resolves an open loop: `x` in a list (ADR-0024 §6). Saves a new `resolution` entry with
   * `resolves` set to the loop's id, in the loop's project, with `text` as its body.
   * `VAULT_FILE_NOT_FOUND` if the loop is gone; `VAULT_DATA_INVALID` if it is not open.
   */
  "entry.resolve": {
    input: z.strictObject({
      path: EntryPath,
      text: z
        .string()
        .max(100_000)
        .refine((t) => t.trim() !== "", "there is no text to save"),
    }),
    output: z.strictObject({ path: z.string().min(1), entry: EntryFrontmatter }),
  },
  /**
   * Moves an entry to `.trash/`, keeping its path there: `Del` in a list (M1.8c). Nothing is
   * deleted, and `entry.undo` puts it back. `VAULT_FILE_NOT_FOUND` if it is gone.
   */
  "entry.trash": {
    input: z.strictObject({ path: EntryPath }),
    output: z.strictObject({
      path: EntryPath,
      /** Where it is now, e.g. `.trash/entries/2026/12/…~2.md`. */
      trashed: z.string().min(1),
    }),
  },
  /**
   * Takes back the newest list action or edit of this session that is not undone yet
   * (ADR-0024 §5): `undone` is absent when there is none. The history is kept until the app
   * closes or another vault opens. When the file changed since the action
   * (`VAULT_FILE_CHANGED`), is gone (`VAULT_FILE_NOT_FOUND`) or its old place is taken
   * (`VAULT_FILE_EXISTS`), nothing is written and the action leaves the history, so the
   * next undo reaches the one before it. Any other failure keeps it, to try again.
   */
  "entry.undo": {
    input: z.strictObject({}),
    output: z.strictObject({ undone: UndoneAction.optional() }),
  },
} as const;

/** The events. */
export const apiEvents = {
  /** Files in the vault changed on disk, by the app or another program; the index has them. */
  "vault.changed": z.strictObject({
    /** The changed paths, from the vault root with `/` separators. */
    paths: z.array(z.string().min(1)),
  }),
  /** Another vault was opened, or the first one; everything read from the old one is stale. */
  "vault.switched": VaultStatus,
  /** Git backup turned on or off, committed, or failed to commit (ADR-0032). */
  "backup.changed": BackupStatus,
  /** The quick-capture window was just shown: the cursor goes back into its input. */
  "quick.shown": z.strictObject({}),
} as const;

export type ApiMethod = keyof typeof apiCalls;
export type ApiInput<M extends ApiMethod> = z.infer<(typeof apiCalls)[M]["input"]>;
export type ApiOutput<M extends ApiMethod> = z.infer<(typeof apiCalls)[M]["output"]>;
export type ApiEvent = keyof typeof apiEvents;
export type ApiEventPayload<E extends ApiEvent> = z.infer<(typeof apiEvents)[E]>;

export const API_METHODS = Object.keys(apiCalls) as ApiMethod[];
export const API_EVENTS = Object.keys(apiEvents) as ApiEvent[];

export function isApiMethod(value: unknown): value is ApiMethod {
  return typeof value === "string" && Object.hasOwn(apiCalls, value);
}

export function isApiEvent(value: unknown): value is ApiEvent {
  return typeof value === "string" && Object.hasOwn(apiEvents, value);
}

/**
 * What a call sends back. Errors travel as data, not as a rejected promise: Electron would
 * turn a thrown NgzError into a plain Error and lose its `code`.
 */
export const ApiResult = z.discriminatedUnion("ok", [
  z.strictObject({ ok: z.literal(true), value: z.unknown() }),
  z.strictObject({
    ok: z.literal(false),
    error: z.strictObject({ code: NgzErrorCode, message: z.string() }),
  }),
]);
export type ApiResult = z.infer<typeof ApiResult>;
