// The open vault in the main process: one index kept open, kept current by a watcher, and the
// vault's settings read once for saving (docs/SPEC.md §3). No Electron here, so it is tested
// with plain Node; index.ts connects `onChanged` to the windows.
import type { ApiInput, ApiOutput, CaptureWarning, ProjectFrontmatter } from "@ngz/contracts";
import { createProject, VaultIndex, type VaultWatcher, watchVault } from "@ngz/core";
import { type CaptureVault, captureEntry, loadCaptureVault, previewEntry } from "@ngz/parser";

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
