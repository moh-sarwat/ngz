// Watches a vault folder for files changed by any program (docs/SPEC.md §3: the CLI, a sync
// tool, an editor) and reports them in batches. Uses chokidar v4 (pure JavaScript). NGZ's own
// folders are skipped: .ngz/ (index, temp files of atomic saves), .trash/ and .git/.
import { relative, sep } from "node:path";
import { type FSWatcher, watch } from "chokidar";

/** Top-level folders whose changes are never reported. */
const SKIPPED = new Set([".ngz", ".trash", ".git"]);

/** How long the watcher waits after the last change before reporting a batch. */
export const WATCH_SETTLE_MS = 100;

export interface VaultWatcherOptions {
  readonly vault: string;
  /**
   * Called with the paths changed since the last call: from the vault root, `/` separators,
   * files or folders, sorted. Never runs twice at once: changes seen meanwhile wait for it.
   */
  readonly onChange: (paths: string[]) => void | Promise<void>;
  /** Called if watching or `onChange` fails. Watching goes on. */
  readonly onError: (error: unknown) => void;
  readonly settleMs?: number | undefined;
}

export interface VaultWatcher {
  /** Stops watching. Changes not yet reported are dropped. */
  close(): Promise<void>;
}

/** True for a path (from the vault root) the watcher never reports. */
export function isSkippedPath(rel: string): boolean {
  const first = rel.split(/[\\/]/, 1)[0] ?? "";
  return SKIPPED.has(first) || first === "..";
}

/** Starts watching. Resolves once the watcher has read the folder and is reporting changes. */
export async function watchVault(options: VaultWatcherOptions): Promise<VaultWatcher> {
  const { vault, onChange, onError } = options;
  const settleMs = options.settleMs ?? WATCH_SETTLE_MS;
  const toRel = (path: string) => relative(vault, path).split(sep).join("/");

  const watcher: FSWatcher = watch(vault, {
    ignoreInitial: true,
    ignored: (path) => {
      const rel = toRel(path);
      return rel !== "" && isSkippedPath(rel);
    },
  });

  let pending = new Set<string>();
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> | undefined;
  let closed = false;

  const flush = async (): Promise<void> => {
    timer = undefined;
    if (running !== undefined) return; // the running batch schedules the next one
    while (!closed && pending.size > 0) {
      const batch = [...pending].sort();
      pending = new Set();
      running = (async () => {
        try {
          await onChange(batch);
        } catch (error) {
          onError(error);
        }
      })();
      await running;
      running = undefined;
    }
  };

  watcher.on("all", (_event, path) => {
    const rel = toRel(path);
    if (rel === "" || isSkippedPath(rel)) return;
    pending.add(rel);
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => void flush(), settleMs);
  });
  watcher.on("error", onError);

  await new Promise<void>((resolve) => watcher.once("ready", () => resolve()));
  return {
    async close() {
      closed = true;
      if (timer !== undefined) clearTimeout(timer);
      await watcher.close();
      await running;
    },
  };
}
