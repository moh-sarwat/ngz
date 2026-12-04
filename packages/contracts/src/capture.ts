// What saving one typed line reports back, besides the saved entry: hints about the line
// (a token not used, a type left to the default) and warnings about the vault (people.yaml or
// the index not updated). Codes, not sentences, so the CLI writes English and the UI can
// translate them. Each code is stable: never renamed or reused for something else.
import { z } from "zod";
import { Problem } from "./errors.js";
import { Slug } from "./primitives.js";

/** A type that has a due date, for "use !a (action) or !w (waiting)". */
export const DueTypeRef = z.strictObject({ key: z.string().min(1), letter: z.string().min(1) });
export type DueTypeRef = z.infer<typeof DueTypeRef>;

/** Something about the line the user may want to fix. The entry is saved either way. */
export const CaptureHint = z.discriminatedUnion("code", [
  /** `#name` matched no project, or more than one; it stays in the text. */
  z.strictObject({ code: z.literal("PROJECT_NOT_MATCHED"), raw: z.string() }),
  /** `!x` matched no type; it stays in the text. */
  z.strictObject({ code: z.literal("TYPE_NOT_MATCHED"), raw: z.string() }),
  /** `^…` or `due:…` is not a date NGZ can read; it stays in the text. */
  z.strictObject({ code: z.literal("DATE_UNREADABLE"), raw: z.string() }),
  /** A second `due:`; only the first counts, this one stays in the text. */
  z.strictObject({ code: z.literal("DUE_SECOND"), raw: z.string() }),
  /** `due:` with no type given, so no due date can be set (ADR-0016). */
  z.strictObject({
    code: z.literal("DUE_NO_TYPE"),
    raw: z.string(),
    dueTypes: z.array(DueTypeRef),
  }),
  /** `due:` on a type without a due date (ADR-0016). */
  z.strictObject({
    code: z.literal("DUE_NOT_ON_TYPE"),
    raw: z.string(),
    type: z.string().min(1),
    dueTypes: z.array(DueTypeRef),
  }),
  /** A near miss points to this project; suggested, never applied (ADR-0012). */
  z.strictObject({ code: z.literal("PROJECT_SUGGESTED"), project: Slug }),
  /** No type typed or found, so the entry was saved with the fallback type. */
  z.strictObject({ code: z.literal("TYPE_DEFAULTED"), type: z.string().min(1) }),
]);
export type CaptureHint = z.infer<typeof CaptureHint>;

/** Something in the vault that went wrong around the save. The entry is saved either way. */
export const CaptureWarning = z.discriminatedUnion("code", [
  /** people.yaml could not be read, so every @mention was read as a new person. */
  z.strictObject({ code: z.literal("PEOPLE_UNREADABLE"), problem: Problem }),
  /** The new @people could not be added to people.yaml. */
  z.strictObject({ code: z.literal("PEOPLE_NOT_SAVED"), message: z.string() }),
  /** The search index was not updated; a reindex fixes it. */
  z.strictObject({ code: z.literal("INDEX_NOT_UPDATED"), message: z.string() }),
]);
export type CaptureWarning = z.infer<typeof CaptureWarning>;
