// The open vault in the main process: one index kept open, kept current by a watcher, and the
// vault's settings read once for saving (docs/SPEC.md §3). No Electron here, so it is tested
// with plain Node; index.ts connects `onChanged` to the windows. It also keeps the undo
// history of this session (ADR-0024 §5): one service per open vault, so the history goes
// when the app closes or another vault opens.
import { stat } from "node:fs/promises";
import { join } from "node:path";
import {
  type ApiInput,
  type ApiOutput,
  type CaptureWarning,
  type EntrySummary,
  NgzError,
  type NgzErrorCode,
  type ProjectFrontmatter,
  projectVersionFor,
  type TodayGroup,
  type UndoneAction,
} from "@ngz/contracts";
import {
  createProject,
  type FileSnapshot,
  moveToTrash,
  readProject,
  renameProject as renameProjectFiles,
  restoreFromTrash,
  snapshotFile,
  updateProject,
  VaultIndex,
  type VaultWatcher,
  watchVault,
  writeBack,
} from "@ngz/core";
import {
  type CaptureVault,
  captureEntry,
  changeEntry,
  editEntry,
  loadCaptureVault,
  previewEntry,
  readDateText,
  readEntryForEdit,
  resolveEntry,
  setProjectStatus,
} from "@ngz/parser";

export interface VaultServiceOptions {
  readonly vault: string;
  /** Told about every change once the index has it: saves made here and changes from outside. */
  readonly onChanged: (paths: string[]) => void;
  /** Where failures that do not stop the app are written. */
  readonly log: (message: string, error: unknown) => void;
  /** How long the watcher waits for changes to settle; tests make it short. */
  readonly settleMs?: number | undefined;
}

/**
 * One action undo can take back, with what it needs to: where a trashed file went, or the
 * file's bytes from before a change and its hash right after.
 */
type UndoStep =
  | { readonly action: "trash"; readonly from: string; readonly to: string; readonly hash: string }
  | {
      readonly action: "change";
      readonly field: "type" | "project" | "due" | "occurred";
      readonly before: FileSnapshot;
      readonly after: string;
    }
  | { readonly action: "edit"; readonly before: FileSnapshot; readonly after: string }
  | {
      readonly action: "resolve";
      readonly loop: string;
      readonly resolution: string;
      readonly hash: string;
    }
  | {
      readonly action: "status";
      readonly project: string;
      readonly entry: string;
      readonly hash: string;
    };

/** An undo that fails with one of these can never work, so the action leaves the history. */
const UNDO_IMPOSSIBLE: ReadonlySet<NgzErrorCode> = new Set([
  "VAULT_FILE_CHANGED",
  "VAULT_FILE_NOT_FOUND",
  "VAULT_FILE_EXISTS",
]);

/** A change to one of these means the settings used for saving must be read again. */
function changesSettings(path: string): boolean {
  return (
    path === "ngz.yaml" ||
    path === "types.yaml" ||
    path === "people.yaml" ||
    path === "projects" ||
    path.startsWith("projects/")
  );
}

export class VaultService {
  /** This session's undoable actions, oldest first. */
  private readonly history: UndoStep[] = [];

  private constructor(
    private readonly options: VaultServiceOptions,
    private readonly index: VaultIndex,
    private context: CaptureVault,
    private watcher: VaultWatcher | undefined,
  ) {}

  /**
   * Opens the vault: starts watching, then brings the index up to date with files changed
   * while the app was closed. Watching first means a change made while the app opens is
   * caught by one or the other. (On macOS a watcher can miss changes in its first moments.)
   * Throws `VAULT_FILE_INVALID` if ngz.yaml or types.yaml cannot be used.
   */
  static async open(options: VaultServiceOptions): Promise<VaultService> {
    const context = await loadCaptureVault(options.vault);
    const index = VaultIndex.open(options.vault);
    const service = new VaultService(options, index, context, undefined);
    try {
      service.watcher = await watchVault({
        vault: options.vault,
        settleMs: options.settleMs,
        onChange: (paths) => service.changed(paths),
        onError: (error) => options.log("watching the vault failed", error),
      });
      if (index.fresh) await index.reindex();
      else await index.refresh();
      return service;
    } catch (error) {
      await service.close();
      throw error;
    }
  }

  get vault(): string {
    return this.options.vault;
  }

  /**
   * Saves one typed line. The entry is on disk before anything else runs; the index is then
   * updated so it holds the entry when this returns. A failure after the save is a warning.
   */
  async capture(text: string, now?: Date): Promise<ApiOutput<"entry.capture">> {
    const saved = await captureEntry(this.context, text, { source: "typed", now });
    const warnings: CaptureWarning[] = [...this.context.warnings, ...saved.warnings];
    try {
      await this.index.update([saved.path]);
    } catch (error) {
      this.options.log("updating the index after a save failed", error);
      warnings.push({ code: "INDEX_NOT_UPDATED", message: message(error) });
    }
    this.options.onChanged([saved.path]);
    return {
      path: saved.path,
      entry: saved.entry,
      hints: saved.hints,
      warnings,
      peopleAdded: saved.peopleAdded,
    };
  }

  /**
   * Today's entries by local time: logged today or happened today (ADR-0023 addendum),
   * grouped by project. The project with the newest entry comes first, the Inbox last.
   */
  today(now: Date = new Date()): ApiOutput<"entry.today"> {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const entries = this.index.dayEntries({ start: start.getTime(), end: end.getTime() });
    // Entries come newest logged first, so groups are made in the order wanted.
    const groups = new Map<string | undefined, TodayGroup>();
    const open = this.openIds();
    for (const entry of entries) {
      let group = groups.get(entry.project);
      if (group === undefined) {
        group = { entries: [] };
        if (entry.project !== undefined) {
          const name = this.context.projectNames.get(entry.project) ?? entry.project;
          group.project = { slug: entry.project, name };
        }
        groups.set(entry.project, group);
      }
      group.entries.push({ ...this.withLabel(entry), open: open.has(entry.id) });
    }
    const inbox = groups.get(undefined);
    groups.delete(undefined);
    return { groups: inbox === undefined ? [...groups.values()] : [...groups.values(), inbox] };
  }

  /**
   * The projects `g p` offers (ADR-0025 §1): not archived, the newest logged first, then
   * those with no entries by name. With `includeArchived` (the palette, ADR-0028 §4) the
   * archived ones follow in the same order, marked.
   */
  projectList({
    includeArchived = false,
  }: {
    includeArchived?: boolean | undefined;
  } = {}): ApiOutput<"project.list"> {
    const status = new Map(this.index.projectStates().map((p) => [p.slug, p.status]));
    const lastLogged = this.index.lastLogged();
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
    const projects = this.context.projects
      .filter((p) => includeArchived || p.archived !== true)
      .map((p) => {
        const logged = lastLogged.get(p.slug);
        return {
          slug: p.slug,
          name: p.name,
          aliases: p.aliases ?? [],
          status: status.get(p.slug) ?? ("unset" as const),
          ...(logged === undefined ? {} : { lastLogged: logged }),
          ...(p.archived === true ? { archived: true as const } : {}),
        };
      })
      .sort((a, b) => {
        if ((a.archived === true) !== (b.archived === true)) return a.archived === true ? 1 : -1;
        if (a.lastLogged === undefined || b.lastLogged === undefined) {
          if (a.lastLogged !== b.lastLogged) return a.lastLogged === undefined ? 1 : -1;
          return byName(a, b);
        }
        return Date.parse(b.lastLogged) - Date.parse(a.lastLogged) || byName(a, b);
      });
    return { projects };
  }

  /**
   * One project's status card and timeline (ADR-0025 §2). Throws `VAULT_FILE_NOT_FOUND`
   * when the vault has no project file with that slug.
   */
  projectView(slug: string): ApiOutput<"project.view"> {
    const state = this.index.projectStates().find((p) => p.slug === slug);
    if (state === undefined) {
      throw new NgzError("VAULT_FILE_NOT_FOUND", `there is no project "${slug}"`);
    }
    const loops = this.index.openLoops({ project: slug });
    const open = new Set(loops.map((e) => e.id));
    const listed = (entry: EntrySummary) => ({
      ...this.withLabel(entry),
      open: open.has(entry.id),
    });

    const counts = new Map<string, number>();
    for (const loop of loops) counts.set(loop.type, (counts.get(loop.type) ?? 0) + 1);
    const types = this.context.types;
    const loopCounts = [
      ...types.map((t) => t.key).filter((key) => counts.has(key)),
      // A loop whose type left types.yaml (counted by the built-in list): after the rest.
      ...[...counts.keys()].filter((key) => !types.some((t) => t.key === key)).sort(),
    ].map((key) => {
      const { typeLabel } = this.withLabel({ type: key });
      return {
        type: key,
        label: typeLabel.label,
        labelAr: typeLabel.labelAr,
        count: counts.get(key) ?? 0,
      };
    });

    const dueTypes = new Set(types.filter((t) => t.fields?.includes("due")).map((t) => t.key));
    // Loops come oldest first; a stable sort by due date keeps that order within a date.
    const nextActions = loops
      .filter((e) => dueTypes.has(e.type))
      .sort((a, b) => {
        if (a.due === undefined || b.due === undefined) {
          return a.due === b.due ? 0 : a.due === undefined ? 1 : -1;
        }
        return a.due < b.due ? -1 : a.due > b.due ? 1 : 0;
      })
      .map(listed);

    const timeline = this.index.entries({ project: slug }).map(listed);
    const decisions = timeline.filter((e) => e.type === "decision").slice(0, 5);
    const { statusEntry } = state;
    return {
      project: { slug: state.slug, name: state.name, archived: state.archived },
      status: state.status,
      ...(statusEntry === undefined ? {} : { statusEntry: listed(statusEntry) }),
      loops: loopCounts,
      nextActions,
      decisions,
      timeline,
    };
  }

  /**
   * Every entry for the timeline (ADR-0026), newest first by when it happened, each with its
   * type's labels and whether it is an open loop.
   */
  timelineView(): ApiOutput<"timeline.view"> {
    const open = new Set(this.index.openLoops().map((e) => e.id));
    return {
      entries: this.index.entries().map((entry) => ({
        ...this.withLabel(entry),
        open: open.has(entry.id),
      })),
    };
  }

  /** Search (`/`, ADR-0028): the matching entries, newest first, as the timeline shows them. */
  search(query: string): ApiOutput<"search.run"> {
    const found = this.index.searchEntries(query);
    const open = found.entries.length === 0 ? new Set<string>() : this.openIds();
    return {
      entries: found.entries.map((entry) => ({
        ...this.withLabel(entry),
        open: open.has(entry.id),
      })),
      total: found.total,
      unreadable: found.unreadable,
    };
  }

  /** What the top bar shows (ADR-0028 §2, §3): the Inbox's size and the Problems'. */
  counts(): ApiOutput<"vault.counts"> {
    return { inbox: this.index.inbox().length, problems: this.index.problems().length };
  }

  /** The Inbox (`g i`, ADR-0028 §2): entries with no project, newest first. */
  inboxView(): ApiOutput<"inbox.view"> {
    const entries = this.index.inbox();
    const open = entries.length === 0 ? new Set<string>() : this.openIds();
    return {
      entries: entries.map((entry) => ({ ...this.withLabel(entry), open: open.has(entry.id) })),
    };
  }

  /** Problems (`g x`, ADR-0028 §3), by path then code, as `ngz doctor` prints them. */
  problemsList(): ApiOutput<"problems.list"> {
    return { problems: this.index.problems() };
  }

  /**
   * The absolute path to show for a Problem's file (`o`, ADR-0028 addendum): the file, or
   * the vault's ngz.yaml when the file is missing, so its folder opens. Only a path on the
   * Problems list is accepted, so the UI can't ask for any other file: `VAULT_FILE_NOT_FOUND`.
   */
  async revealTarget(path: string): Promise<string> {
    if (!this.index.problems().some((p) => p.path === path)) {
      throw new NgzError("VAULT_FILE_NOT_FOUND", `${path} is not on the Problems list`);
    }
    const file = join(this.options.vault, ...path.split("/"));
    const there = await stat(file).then(
      () => true,
      () => false,
    );
    return there ? file : join(this.options.vault, "ngz.yaml");
  }

  /** The newest entry in the vault as text to edit, or nothing when it has none. */
  async latest(): Promise<ApiOutput<"entry.latest">> {
    const newest = this.index.newestEntry();
    if (newest === undefined) return {};
    const read = await readEntryForEdit(this.context, newest.path);
    return { entry: { path: read.path, hash: read.hash, text: read.text } };
  }

  /** One entry as text to edit (ADR-0024). Throws `VAULT_FILE_NOT_FOUND` if it is gone. */
  async read(path: string): Promise<ApiOutput<"entry.read">> {
    const read = await readEntryForEdit(this.context, path);
    return { entry: { path: read.path, hash: read.hash, text: read.text } };
  }

  /**
   * Saves text over an entry read with `latest` or `read` (ADR-0023 §4, ADR-0024). Throws `VAULT_FILE_CHANGED`
   * if the file changed since; the index is updated before this returns.
   */
  async update(input: ApiInput<"entry.update">, now?: Date): Promise<ApiOutput<"entry.update">> {
    // The copy for undo must be what the edit replaces: the file as read for editing.
    const before = await this.snapshotIfThere(input.path);
    if (before !== undefined && before.hash !== input.hash) {
      throw new NgzError("VAULT_FILE_CHANGED", `${input.path} changed on disk since it was read`);
    }
    const saved = await editEntry(this.context, input, input.text, now);
    if (saved.changed && before !== undefined && saved.hash !== null) {
      this.history.push({ action: "edit", before, after: saved.hash });
    }
    const warnings: CaptureWarning[] = [...this.context.warnings, ...saved.warnings];
    if (saved.changed) {
      try {
        await this.index.update([saved.path]);
      } catch (error) {
        this.options.log("updating the index after an edit failed", error);
        warnings.push({ code: "INDEX_NOT_UPDATED", message: message(error) });
      }
      this.options.onChanged([saved.path]);
    }
    return {
      path: saved.path,
      entry: saved.entry,
      changed: saved.changed,
      hints: saved.hints,
      warnings,
      peopleAdded: saved.peopleAdded,
    };
  }

  /** What `t` and `p` offer: the types in types.yaml's order, open projects by name. */
  choices(): ApiOutput<"entry.choices"> {
    const types = this.context.types.map((t) => ({
      key: t.key,
      label: t.label,
      labelAr: t.label_ar,
      letter: t.letter,
      loop: t.loop,
      due: t.fields?.includes("due") ?? false,
    }));
    const projects = this.context.projects
      .filter((p) => p.archived !== true)
      .map((p) => ({ slug: p.slug, name: p.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return { types, projects };
  }

  /** What the capture input suggests after `#`, `!` and `@` (M1.7c). */
  vocabulary(): ApiOutput<"entry.vocabulary"> {
    const { types } = this.choices();
    const projects = this.context.projects
      .filter((p) => p.archived !== true)
      .map((p) => ({ slug: p.slug, name: p.name, aliases: p.aliases ?? [] }));
    const people = this.context.people.map((p) => ({
      handle: p.handle,
      name: p.name,
      aliases: p.aliases ?? [],
    }));
    return { projects, types, people };
  }

  /** Reads a date for `d`'s box, as `^` or `due:` would. */
  readDate(input: ApiInput<"entry.readDate">, now?: Date): ApiOutput<"entry.readDate"> {
    const date = readDateText(this.context, input.text, input.direction, now);
    return date === undefined ? {} : { date };
  }

  /** Changes one field: `t`, `p` or `d` (ADR-0024). The index has it when this returns. */
  async change(input: ApiInput<"entry.change">, now?: Date): Promise<ApiOutput<"entry.change">> {
    const before = await snapshotFile(this.options.vault, input.path);
    const saved = await changeEntry(this.context, input.path, input.change, now, before.hash);
    if (saved.changed) {
      if (saved.hash !== null) {
        this.history.push({
          action: "change",
          field: input.change.field,
          before,
          after: saved.hash,
        });
      }
      await this.indexSaved([saved.path], "a change");
    }
    return { path: saved.path, entry: saved.entry, changed: saved.changed };
  }

  /** Sets a project's status with a `status` entry: `s` (ADR-0025 §3). Undo takes it back. */
  async setStatus(
    input: ApiInput<"project.setStatus">,
    now?: Date,
  ): Promise<ApiOutput<"project.setStatus">> {
    const saved = await setProjectStatus(this.context, input.slug, input.status, input.text, now);
    if (saved.hash !== null) {
      this.history.push({
        action: "status",
        project: input.slug,
        entry: saved.path,
        hash: saved.hash,
      });
    }
    await this.indexSaved([saved.path], "setting a status");
    return { path: saved.path, entry: saved.entry };
  }

  /** Resolves an open loop with a `resolution` entry: `x` (ADR-0024 §6). */
  async resolve(input: ApiInput<"entry.resolve">, now?: Date): Promise<ApiOutput<"entry.resolve">> {
    const open = this.openIds();
    const saved = await resolveEntry(
      this.context,
      input.path,
      input.text,
      (id) => open.has(id),
      now,
    );
    if (saved.hash !== null) {
      this.history.push({
        action: "resolve",
        loop: input.path,
        resolution: saved.path,
        hash: saved.hash,
      });
    }
    await this.indexSaved([saved.path], "resolving a loop");
    return { path: saved.path, entry: saved.entry };
  }

  /** Moves an entry to `.trash/`: `Del` (M1.8c). Undo puts it back. */
  async trash(path: string): Promise<ApiOutput<"entry.trash">> {
    const { hash } = await snapshotFile(this.options.vault, path);
    const moved = await moveToTrash(this.options.vault, path, { hash });
    this.history.push({ action: "trash", from: moved.from, to: moved.to, hash });
    await this.indexSaved([moved.from], "moving to the trash");
    return { path: moved.from, trashed: moved.to };
  }

  /**
   * Takes back the newest action in the history (ADR-0024 §5). An undo that can never work
   * (the file changed, is gone, or its place is taken) drops the action and throws; any other
   * failure keeps it, to try again.
   */
  async undo(): Promise<ApiOutput<"entry.undo">> {
    // Taken off before any wait, so two undos at once never take back the same action.
    const step = this.history.pop();
    if (step === undefined) return {};
    let undone: UndoneAction;
    let paths: string[];
    try {
      [undone, paths] = await this.undoStep(step);
    } catch (error) {
      if (!(error instanceof NgzError && UNDO_IMPOSSIBLE.has(error.code))) {
        this.history.push(step);
      }
      throw error;
    }
    await this.indexSaved(paths, "an undo");
    return { undone };
  }

  /** Undoes one step; gives what was undone and the vault paths that changed. */
  private async undoStep(step: UndoStep): Promise<[UndoneAction, string[]]> {
    const vault = this.options.vault;
    switch (step.action) {
      case "trash":
        await restoreFromTrash(vault, step.to, step.from, { hash: step.hash });
        return [{ action: "trash", path: step.from }, [step.from]];
      case "change":
        await writeBack(vault, step.before, step.after);
        return [
          { action: "change", field: step.field, path: step.before.path },
          [step.before.path],
        ];
      case "edit":
        await writeBack(vault, step.before, step.after);
        return [{ action: "edit", path: step.before.path }, [step.before.path]];
      case "resolve":
        // Never deleted (CLAUDE.md hard rule 1): the resolution goes to the trash.
        await moveToTrash(vault, step.resolution, { hash: step.hash });
        return [{ action: "resolve", path: step.loop }, [step.resolution]];
      case "status":
        // The status entry goes to the trash, so the one before it sets the status again.
        await moveToTrash(vault, step.entry, { hash: step.hash });
        return [{ action: "status", project: step.project }, [step.entry]];
    }
  }

  /** A copy of the file for undo, or undefined when it is not there (the save then says why). */
  private async snapshotIfThere(path: string): Promise<FileSnapshot | undefined> {
    try {
      return await snapshotFile(this.options.vault, path);
    } catch (error) {
      if (error instanceof NgzError && error.code === "VAULT_FILE_NOT_FOUND") return undefined;
      throw error;
    }
  }

  /** Ids of the open loops, from the index. */
  private openIds(): Set<string> {
    return new Set(this.index.openLoops().map((e) => e.id));
  }

  /** Puts saved files in the index and tells the windows; a failure is logged, not thrown. */
  private async indexSaved(paths: string[], what: string): Promise<void> {
    try {
      await this.index.update(paths);
    } catch (error) {
      this.options.log(`updating the index after ${what} failed`, error);
    }
    this.options.onChanged(paths);
  }

  private withLabel<T extends Pick<EntrySummary, "type">>(entry: T) {
    const labels = this.context.typeLabels.get(entry.type);
    return {
      ...entry,
      typeLabel: { label: labels?.label ?? entry.type, labelAr: labels?.label_ar ?? entry.type },
    };
  }

  /** What `capture` would do with `text`, saving nothing (ADR-0023). */
  preview(text: string, now?: Date): ApiOutput<"entry.preview"> {
    return previewEntry(this.context, text, now);
  }

  /**
   * Adds a project, as `ngz project add` does (ADR-0015). The settings used for saving are
   * read again before this returns, so a `#slug` captured next finds it. Throws
   * `VAULT_FILE_EXISTS` if the slug is taken; a failure after the save is logged.
   */
  async addProject(input: ApiInput<"project.add">): Promise<ApiOutput<"project.add">> {
    const data: ProjectFrontmatter = {
      v: projectVersionFor(this.context.format),
      slug: input.slug,
      name: input.name,
      aliases: input.aliases ?? [],
    };
    const saved = await createProject(this.options.vault, data, "");
    try {
      await this.index.update([saved.path]);
    } catch (error) {
      this.options.log("updating the index after adding a project failed", error);
    }
    await this.reloadSettings();
    this.options.onChanged([saved.path]);
    return { path: saved.path, project: saved.data };
  }

  /**
   * Changes a project's name and slug: `r` on the project screen (ADR-0025 §4). A new slug
   * runs the same rename as `ngz project rename` (ADR-0015) first, then a new name edits the
   * project file. Neither goes into the undo history. The settings used for saving are read
   * again before this returns, so `#newslug` works in the next capture.
   */
  async renameProject(input: ApiInput<"project.rename">): Promise<ApiOutput<"project.rename">> {
    const vault = this.options.vault;
    let path = `projects/${input.slug}.md`;
    const changed: string[] = [];
    let entries = 0;
    if (input.newSlug !== undefined && input.newSlug !== input.slug) {
      const renamed = await renameProjectFiles(vault, input.slug, input.newSlug);
      changed.push(path, renamed.project, ...renamed.entries);
      path = renamed.project;
      entries = renamed.entries.length;
    }
    const read = await readProject(vault, path);
    if (!read.ok) {
      if (read.problem.code === "FILE_MISSING") {
        throw new NgzError("VAULT_FILE_NOT_FOUND", `there is no project "${input.slug}"`);
      }
      throw new NgzError(
        "VAULT_FILE_INVALID",
        `${read.problem.path} does not parse (${read.problem.message})`,
      );
    }
    let project = read.file.data;
    if (project.name !== input.name) {
      project = (await updateProject(vault, read.file, { set: { name: input.name } })).data;
      if (!changed.includes(path)) changed.push(path);
    }
    if (changed.length === 0) return { path, project, entries };

    try {
      await this.index.update(changed);
    } catch (error) {
      this.options.log("updating the index after renaming a project failed", error);
    }
    await this.reloadSettings();
    this.options.onChanged(changed);
    return { path, project, entries };
  }

  /** Shortcut remaps from ngz.yaml, as last read. */
  get shortcutRemaps(): Record<string, string> {
    return { ...this.context.shortcuts };
  }

  /** Stops watching and closes the index. */
  async close(): Promise<void> {
    const watcher = this.watcher;
    this.watcher = undefined;
    await watcher?.close();
    this.index.close();
  }

  /**
   * Files changed on disk. The app's own saves come through here too, a moment after
   * `capture` indexed them; updating again reads the same file and changes nothing.
   */
  private async changed(paths: string[]): Promise<void> {
    await this.index.update(paths);
    if (paths.some(changesSettings)) await this.reloadSettings();
    this.options.onChanged(paths);
  }

  private async reloadSettings(): Promise<void> {
    try {
      this.context = await loadCaptureVault(this.options.vault);
    } catch (error) {
      // A broken types.yaml mid-edit: keep saving with the settings read last time.
      this.options.log("re-reading the vault settings failed; keeping the last ones", error);
    }
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
