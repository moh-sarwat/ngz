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
}

/** Exit codes: 0 done, 1 the command failed, 2 it was typed wrong. */
export const EXIT = { ok: 0, failed: 1, usage: 2 } as const;
export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

/** A mistake in how the command was typed; main prints it with the usage hint. */
export class UsageError extends Error {
  override readonly name = "UsageError";
}
