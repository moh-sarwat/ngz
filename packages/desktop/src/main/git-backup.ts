// Git backup (ADR-0017, ADR-0032): commits the open vault with the `git` already installed,
// a minute after the last change, in the background. It runs after saves, never inside one,
// so a slow or failing Git never holds a save up. It only ever runs `init`, `add`, `rm
// --cached` and `commit`: nothing that changes the files in the vault folder, apart from one
// `.ngz/` line added to `.gitignore`. No Electron here, so it is tested with plain Node.
import { execFile } from "node:child_process";
import { appendFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { type BackupStatus, NgzError } from "@ngz/contracts";

/** What one Git command ended with. A non-zero `code` is Git's own failure, not a throw. */
export interface GitResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs `git` with `args` in `cwd`. Throws `GIT_NOT_FOUND` when there is no `git` to run. */
export type RunGit = (args: readonly string[], cwd: string) => Promise<GitResult>;

/** How long one Git command may take before it is stopped and counted as failed. */
const COMMAND_TIMEOUT_MS = 30_000;

/** The installed `git`, with no prompts (nobody is there to answer) and English messages. */
export const runGit: RunGit = (args, cwd) =>
  new Promise((resolve, reject) => {
    execFile(
      "git",
      [...args],
      {
        cwd,
        timeout: COMMAND_TIMEOUT_MS,
        windowsHide: true,
        maxBuffer: 16 * 1024 * 1024,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" },
      },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve({ code: 0, stdout, stderr });
        } else if (error.code === "ENOENT") {
          reject(new NgzError("GIT_NOT_FOUND", "git is not installed or not on the PATH"));
        } else if (typeof error.code === "number") {
          resolve({ code: error.code, stdout, stderr });
        } else {
          // Stopped by the timeout, or could not start for another reason.
          reject(new NgzError("GIT_FAILED", `git ${args[0] ?? ""}: ${error.message}`));
        }
      },
    );
  });

/** Lines that already keep `.ngz/` out are left alone; see ensureIgnored. */
const NGZ_LINE = ".ngz/";

/** The identity used when Git has none set: a commit can't be made without one. */
const FALLBACK_NAME = "NGZ";
const FALLBACK_EMAIL = "ngz@localhost";

export interface GitBackupOptions {
  /** The vault folder, absolute. */
  readonly vault: string;
  /** Told each time the status changes: turned on or off, committed, failed. */
  readonly onStatus: (status: BackupStatus) => void;
  readonly log: (message: string, error: unknown) => void;
  readonly git?: RunGit | undefined;
  /** How long after the last change the commit runs; tests make it short. */
  readonly delayMs?: number | undefined;
  readonly now?: (() => Date) | undefined;
}

/** Git backup for one open vault. Off until turned on. */
export class GitBackup {
  private on = false;
  private lastCommit: string | undefined;
  private failure: { code: NgzError["code"]; message: string; at: string } | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Every run waits for the one before, so two commits never overlap. */
  private queue: Promise<unknown> = Promise.resolve();
  private readonly git: RunGit;
  private readonly delayMs: number;
  private readonly now: () => Date;

  constructor(private readonly options: GitBackupOptions) {
    this.git = options.git ?? runGit;
    this.delayMs = options.delayMs ?? 60_000;
    this.now = options.now ?? (() => new Date());
  }

  get vault(): string {
    return this.options.vault;
  }

  status(): BackupStatus {
    if (!this.on) return { state: "off" };
    return {
      state: "on",
      ...(this.lastCommit === undefined ? {} : { lastCommit: this.lastCommit }),
      ...(this.failure === undefined ? {} : { failure: this.failure }),
    };
  }

  /**
   * Turns backup on when the user asks: sets the repository up and commits what is there.
   * If that fails, backup stays off and the error is thrown, so the user sees why at once.
   */
  turnOn(): Promise<BackupStatus> {
    return this.serial(async () => {
      if (!this.on) {
        await this.backUp();
        this.on = true;
        this.failure = undefined;
        this.emit();
      }
      return this.status();
    });
  }

  /**
   * Turns backup on again when a vault it was on for opens. Never throws: a failure is shown
   * in the status and tried again a minute later, as for any commit.
   */
  resume(): Promise<BackupStatus> {
    this.on = true;
    this.emit();
    return this.serial(async () => {
      await this.attempt();
      return this.status();
    });
  }

  /** Turns backup off. The repository and its commits stay as they are. */
  turnOff(): BackupStatus {
    this.on = false;
    this.failure = undefined;
    this.clearTimer();
    this.emit();
    return this.status();
  }

  /** Something in the vault changed: the commit runs a minute after the last change. */
  changed(): void {
    if (!this.on) return;
    this.schedule();
  }

  /**
   * Stops the backup, for quitting or opening another vault. A commit that was waiting runs
   * now, for at most `limitMs`, so the last minute of work is not left out.
   */
  async close(limitMs = 5_000): Promise<void> {
    const waiting = this.timer !== undefined;
    this.clearTimer();
    if (this.on && waiting) {
      let limit: ReturnType<typeof setTimeout> | undefined;
      const timedOut = new Promise<void>((resolve) => {
        limit = setTimeout(resolve, limitMs);
      });
      await Promise.race([this.serial(() => this.attempt()), timedOut]);
      clearTimeout(limit);
    }
    this.on = false;
  }

  private schedule(): void {
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.serial(() => this.attempt());
    }, this.delayMs);
    this.timer.unref?.();
  }

  private clearTimer(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }

  /** One backup while on; a failure is kept in the status and tried again later. */
  private async attempt(): Promise<void> {
    if (!this.on) return;
    try {
      const committed = await this.backUp();
      if (committed || this.failure !== undefined) {
        this.failure = undefined;
        this.emit();
      }
    } catch (error) {
      this.options.log(`git backup of ${this.vault} failed`, error);
      const code = error instanceof NgzError ? error.code : "GIT_FAILED";
      const message = error instanceof Error ? error.message : String(error);
      this.failure = { code, message, at: this.now().toISOString() };
      this.emit();
      if (this.on) this.schedule();
    }
  }

  /**
   * Sets the repository up, then commits every change in the vault, if there are any. True
   * when it made a commit. The status is told by the caller, once the run is over.
   */
  private async backUp(): Promise<boolean> {
    await this.ensureRepository();
    await this.ensureIgnored();
    await this.run(["add", "--all"]);
    const staged = await this.run(["diff", "--cached", "--name-only", "-z"]);
    const count = staged.stdout.split("\0").filter((name) => name !== "").length;
    if (count === 0) return false;
    const identity = await this.identity();
    const message = `NGZ backup: ${count} ${count === 1 ? "file" : "files"} changed`;
    await this.run([...identity, "commit", "--quiet", "--message", message]);
    this.lastCommit = this.now().toISOString();
    return true;
  }

  /**
   * The vault must be a repository of its own: one is made if there is none, and a vault
   * inside another repository is refused, so that repository's other files are never swept in.
   */
  private async ensureRepository(): Promise<void> {
    const prefix = await this.git(["rev-parse", "--show-prefix"], this.vault);
    if (prefix.code === 0) {
      if (prefix.stdout.trim() === "") return;
      const top = await this.git(["rev-parse", "--show-toplevel"], this.vault);
      throw new NgzError(
        "GIT_NESTED_REPO",
        `${this.vault} is inside the Git repository at ${top.stdout.trim()}`,
      );
    }
    if (!/not a git repository/i.test(prefix.stderr)) throw gitFailed("rev-parse", prefix);
    await this.run(["init", "--quiet"]);
  }

  /**
   * Keeps `.ngz/` (the rebuildable index) out of the backup: adds one line to `.gitignore`
   * when nothing ignores it yet, and stops tracking it if it was committed before.
   */
  private async ensureIgnored(): Promise<void> {
    const probe = await this.git(
      ["check-ignore", "--quiet", "--no-index", ".ngz/index"],
      this.vault,
    );
    if (probe.code !== 0) {
      const file = join(this.vault, ".gitignore");
      const text = await readIfThere(file);
      const gap = text === "" || text.endsWith("\n") ? "" : "\n";
      await appendFile(file, `${gap}${NGZ_LINE}\n`, "utf8");
    }
    const tracked = await this.run(["ls-files", "-z", "--", ".ngz"]);
    if (tracked.stdout !== "") {
      await this.run(["rm", "-r", "--cached", "--quiet", "--", ".ngz"]);
    }
  }

  /** `-c` options for the name and email Git has no value for, so the commit can be made. */
  private async identity(): Promise<string[]> {
    const args: string[] = [];
    const name = await this.git(["config", "user.name"], this.vault);
    if (name.code !== 0 || name.stdout.trim() === "") args.push("-c", `user.name=${FALLBACK_NAME}`);
    const email = await this.git(["config", "user.email"], this.vault);
    if (email.code !== 0 || email.stdout.trim() === "") {
      args.push("-c", `user.email=${FALLBACK_EMAIL}`);
    }
    return args;
  }

  /** Runs a Git command that must succeed. */
  private async run(args: readonly string[]): Promise<GitResult> {
    const result = await this.git(args, this.vault);
    // The command's name: the first word that is not an option or an option's value.
    const command = args.find((a) => !a.startsWith("-") && !a.includes("=")) ?? "";
    if (result.code !== 0) throw gitFailed(command, result);
    return result;
  }

  private emit(): void {
    this.options.onStatus(this.status());
  }

  private serial<T>(run: () => Promise<T>): Promise<T> {
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }
}

/** A Git command's failure, in Git's own words. */
function gitFailed(command: string, result: GitResult): NgzError {
  const words = (result.stderr.trim() || result.stdout.trim()).split("\n").slice(0, 3).join(" ");
  return new NgzError("GIT_FAILED", `git ${command} failed: ${words || `exit ${result.code}`}`);
}

async function readIfThere(file: string): Promise<string> {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return "";
    throw new NgzError("GIT_FAILED", `could not read ${file}`, { cause: error });
  }
}
