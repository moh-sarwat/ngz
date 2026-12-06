// Watches a vault folder for files changed by any program (docs/SPEC.md §3: the CLI, a sync
// tool, an editor) and reports them in batches. Uses chokidar v4 (pure JavaScript). NGZ's own
// folders are skipped: .ngz/ (index, temp files of atomic saves), .trash/ and .git/.
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { type FSWatcher, watch } from "chokidar";

/** Top-level folders whose changes are never reported. */
const SKIPPED = new Set([".ngz", ".trash", ".git"]);

/**
 * The file the watcher writes to check that it is really watching (see confirmWatching). In
 * .ngz/, NGZ's own disposable folder, removed once seen, and never reported.
 */
export const WATCH_PROBE = ".ngz/watch-probe";
/** How long to wait for each probe write to be seen before writing it again. */
const PROBE_RETRY_MS = 100;
/** When to stop probing and start anyway, so opening a vault never hangs. */
const PROBE_GIVE_UP_MS = 3000;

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

/**
 * Waits until the watcher really reports changes. On macOS it says it is ready a moment
 * before the system sends it anything, so a file changed in that moment was missed. This
 * writes the probe file until the watcher sees it (at once elsewhere), then removes it. After
 * PROBE_GIVE_UP_MS it stops waiting, so a vault always opens.
 */
async function confirmWatching(
  probe: string,
  onSeen: (seen: (() => void) | undefined) => void,
): Promise<void> {
  await mkdir(join(probe, ".."), { recursive: true });
  const giveUpAt = Date.now() + PROBE_GIVE_UP_MS;
  try {
    for (let n = 0; Date.now() < giveUpAt; n++) {
      let timer: NodeJS.Timeout | undefined;
      const seen = new Promise<boolean>((resolve) => {
        onSeen(() => resolve(true));
        timer = setTimeout(() => resolve(false), PROBE_RETRY_MS);
      });
      await writeFile(probe, String(n), "utf8");
      const found = await seen;
      clearTimeout(timer);
      if (found) return;
    }
  } finally {
    onSeen(undefined);
    await rm(probe, { force: true });
  }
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
    // .ngz/ itself is watched only for the probe; everything else in it is ignored.
    ignored: (path) => {
      const rel = toRel(path);
      return rel !== "" && rel !== ".ngz" && rel !== WATCH_PROBE && isSkippedPath(rel);
    },
  });
  let probeSeen: (() => void) | undefined;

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
    if (rel === WATCH_PROBE) probeSeen?.();
    if (rel === "" || isSkippedPath(rel)) return;
    pending.add(rel);
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => void flush(), settleMs);
  });
  watcher.on("error", onError);

  await new Promise<void>((resolve) => watcher.once("ready", () => resolve()));
  await confirmWatching(join(vault, WATCH_PROBE), (seen) => {
    probeSeen = seen;
  }).catch(onError);
  probeSeen = undefined;
  return {
    async close() {
      closed = true;
      if (timer !== undefined) clearTimeout(timer);
      await watcher.close();
      await running;
    },
  };
}
