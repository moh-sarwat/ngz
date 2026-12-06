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
  /** The file to act on does not exist. */
  "VAULT_FILE_NOT_FOUND",
  /** Only entry and project files can be moved to the trash. */
  "VAULT_NOT_TRASHABLE",
  /** A new vault was refused: the chosen folder already holds files. */
  "VAULT_FOLDER_NOT_EMPTY",
  /** The app has no vault open, so a call that needs one cannot run. */
  "VAULT_NOT_OPEN",
  /** The search index in .ngz/ could not be opened or written (permissions, disk full). */
  "INDEX_FAILED",
  /** The UI asked the main process for a call that does not exist. */
  "API_UNKNOWN_CALL",
  /** A call's input did not match its schema, so the main process did not run it. */
  "API_INPUT_INVALID",
  /** A reply or event from the main process did not match its schema. */
  "API_OUTPUT_INVALID",
  /** A call came from a page that is not the app's own UI. */
  "API_SENDER_REFUSED",
  /** A call failed with an error that is not an NgzError; details are in the app's log. */
  "API_FAILED",
  /** `ngz capture` could not tell where NGZ is: it has not been opened on this computer yet. */
  "APP_NOT_FOUND",
  /** `ngz capture` found where NGZ is, but starting it failed (moved, deleted, not allowed). */
  "APP_START_FAILED",
  /** Git backup could not turn on: `git` is not installed, or not on the PATH (ADR-0032). */
  "GIT_NOT_FOUND",
  /** Git backup was refused: the vault is a folder inside another Git repository. */
  "GIT_NESTED_REPO",
  /** A Git command for the backup failed; the message holds Git's own words. */
  "GIT_FAILED",
]);
export type NgzErrorCode = z.infer<typeof NgzErrorCode>;

export { NgzError } from "./ngz-error.js";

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
  // Checks across files (ADR-0004). The file is still used; the Problem flags it (ADR-0007).
  /** An entry's `type` is neither in types.yaml nor a system type. */
  "TYPE_UNKNOWN",
  /** An entry's `project` has no file at projects/<slug>.md. */
  "PROJECT_MISSING",
  /** A handle in `people` or `owner` is not in people.yaml. */
  "PERSON_UNKNOWN",
  /** An entry has `owner` or `due`, but its type's `fields` do not allow it. */
  "FIELD_NOT_ALLOWED",
  /** A project's `slug` differs from its file name. */
  "SLUG_MISMATCH",
  /** Two or more entry files share one `id` (e.g. a sync tool's conflict copy). */
  "DUPLICATE_ID",
]);
export type ProblemCode = z.infer<typeof ProblemCode>;

/** Codes for a file NGZ cannot use at all: it is left out, and never rewritten. */
export const UNUSABLE_FILE_PROBLEMS: readonly ProblemCode[] = [
  "FILE_MISSING",
  "FRONTMATTER_MISSING",
  "YAML_INVALID",
  "SCHEMA_INVALID",
  "VERSION_TOO_NEW",
];

/**
 * True when the Problem means the file could not be used. Otherwise the file was read and
 * is shown and editable as normal, and the Problem only flags it for fixing (ADR-0007).
 */
export function isUnusableFile(problem: Pick<Problem, "code">): boolean {
  return UNUSABLE_FILE_PROBLEMS.includes(problem.code);
}

/** One file NGZ could not use, with the reason. NGZ never rewrites such a file. */
export const Problem = z.object({
  /** Path from the vault root, with `/` separators on every OS. */
  path: z.string().min(1),
  code: ProblemCode,
  /** Human-readable details, e.g. `people.0: must be lowercase a-z…`. */
  message: z.string(),
});
export type Problem = z.infer<typeof Problem>;
