// The open vault in the main process: one index kept open, kept current by a watcher, and the
// vault's settings read once for saving (docs/SPEC.md §3). No Electron here, so it is tested
// with plain Node; index.ts connects `onChanged` to the windows.
import type {
  ApiInput,
  ApiOutput,
  CaptureWarning,
  EntrySummary,
  ProjectFrontmatter,
  TodayGroup,
} from "@ngz/contracts";
import { createProject, VaultIndex, type VaultWatcher, watchVault } from "@ngz/core";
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
    const saved = await editEntry(this.context, input, input.text, now);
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

  /** Reads a date for `d`'s box, as `^` or `due:` would. */
  readDate(input: ApiInput<"entry.readDate">, now?: Date): ApiOutput<"entry.readDate"> {
    const date = readDateText(this.context, input.text, input.direction, now);
    return date === undefined ? {} : { date };
  }

  /** Changes one field: `t`, `p` or `d` (ADR-0024). The index has it when this returns. */
  async change(input: ApiInput<"entry.change">, now?: Date): Promise<ApiOutput<"entry.change">> {
    const saved = await changeEntry(this.context, input.path, input.change, now);
    if (saved.changed) await this.indexSaved(saved.path, "a change");
    return saved;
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
    await this.indexSaved(saved.path, "resolving a loop");
    return saved;
  }

  /** Ids of the open loops, from the index. */
  private openIds(): Set<string> {
    return new Set(this.index.openLoops().map((e) => e.id));
  }

  /** Puts a saved file in the index and tells the windows; a failure is logged, not thrown. */
  private async indexSaved(path: string, what: string): Promise<void> {
    try {
      await this.index.update([path]);
    } catch (error) {
      this.options.log(`updating the index after ${what} failed`, error);
    }
    this.options.onChanged([path]);
  }

  private withLabel(entry: EntrySummary) {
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
      v: 1,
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
