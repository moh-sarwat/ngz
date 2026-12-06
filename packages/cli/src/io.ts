// What a command may touch outside the vault. Passed in, so tests run without a real terminal,
// a real clock or a real working folder.
export interface Io {
  /** One line to standard output. */
  out(line: string): void;
  /** One line to standard error. */
  err(line: string): void;
  cwd: string;
  env: Readonly<Record<string, string | undefined>>;
  now(): Date;
  /** The system, for where NGZ keeps its settings. */
  platform: NodeJS.Platform;
  /** The user's home folder. */
  home: string;
  /**
   * Starts a program and lets it run on after the command ends. Resolves once it has
   * started; rejects when it can't be (missing, not allowed).
   */
  launch(exec: string, args: readonly string[]): Promise<void>;
}

/** Exit codes: 0 done, 1 the command failed, 2 it was typed wrong. */
export const EXIT = { ok: 0, failed: 1, usage: 2 } as const;
export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

/** A mistake in how the command was typed; main prints it with the usage hint. */
export class UsageError extends Error {
  override readonly name = "UsageError";
}
