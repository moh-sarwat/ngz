// Errors and Problems shared by core, the CLI and the UI. Codes are stable: the UI
// translates them, so a code is never renamed or reused for something else.
import { z } from "zod";

/** Why an operation failed. */
export const NgzErrorCode = z.enum([
  /** No ngz.yaml at the given folder. */
  "VAULT_NOT_FOUND",
  /** A file could not be read from disk (permissions, disk error). */
  "VAULT_READ_FAILED",
  /** A path given to core points outside the vault. */
  "VAULT_PATH_OUTSIDE",
  /** A save was refused: the file changed on disk since NGZ read it (ADR-0005). */
  "VAULT_FILE_CHANGED",
  /** A create was refused: a file already exists at that path. */
  "VAULT_FILE_EXISTS",
  /** A file could not be written (permissions, disk full, held open by another program). */
  "VAULT_WRITE_FAILED",
  /** Data given to core breaks the vault format, so nothing was written. */
  "VAULT_DATA_INVALID",
  /** An edit was refused: the file on disk does not parse, and NGZ never rewrites such a file. */
  "VAULT_FILE_INVALID",
]);
export type NgzErrorCode = z.infer<typeof NgzErrorCode>;

/** The error core throws. `code` is stable; `message` is for logs, not for the UI. */
export class NgzError extends Error {
  override readonly name = "NgzError";
  readonly code: NgzErrorCode;

  constructor(code: NgzErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.code = code;
  }
}

/** Why a vault file is listed in Problems (docs/VAULT_FORMAT.md §2, §10). */
export const ProblemCode = z.enum([
  /** A required file (types.yaml) is missing. */
  "FILE_MISSING",
  /** A Markdown file does not start with a `---` frontmatter block. */
  "FRONTMATTER_MISSING",
  /** The YAML does not parse (syntax error, duplicate key). */
  "YAML_INVALID",
  /** The YAML parses but breaks the format's rules. */
  "SCHEMA_INVALID",
  /** The file (`v`) or vault (`format`) is newer than this build understands. */
  "VERSION_TOO_NEW",
]);
export type ProblemCode = z.infer<typeof ProblemCode>;

/** One file NGZ could not use, with the reason. NGZ never rewrites such a file. */
export const Problem = z.object({
  /** Path from the vault root, with `/` separators on every OS. */
  path: z.string().min(1),
  code: ProblemCode,
  /** Human-readable details, e.g. `people.0: must be lowercase a-z…`. */
  message: z.string(),
});
export type Problem = z.infer<typeof Problem>;
