// What saving one typed line reports back, besides the saved entry: hints about the line
// (a token not used, a type left to the default) and warnings about the vault (people.yaml or
// the index not updated). Codes, not sentences, so the CLI writes English and the UI can
// translate them. Each code is stable: never renamed or reused for something else.
import { z } from "zod";
import { EntrySummary } from "./derived.js";
import { ProjectStatus } from "./entry.js";
import { Problem } from "./errors.js";
import { DateOnly, Handle, Slug } from "./primitives.js";
import { TypeKey } from "./type-def.js";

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
  /**
   * `!status` with no status in the words after it; not used, it stays in the text (M1.7c).
   */
  z.strictObject({ code: z.literal("STATUS_NOT_READ"), raw: z.string() }),
  /** `!resolution` typed: a resolution is made with `x` on the loop; it stays in the text. */
  z.strictObject({ code: z.literal("RESOLUTION_TYPED"), raw: z.string() }),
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

/** Whether a field was typed as a token, or found by the rules in the words. */
const Source = z.enum(["tokens", "rules"]);

/**
 * What saving a line would do, without saving it (`entry.preview`, ADR-0023): the fields as
 * chips, the hints, and a project to offer when `#name` names none.
 */
export const CapturePreview = z.strictObject({
  project: z.strictObject({ slug: Slug, name: z.string().min(1), by: Source }).optional(),
  /** `label` and `labelAr` from types.yaml; a system type's key stands in for both. */
  type: z
    .strictObject({
      key: z.string().min(1),
      label: z.string().min(1),
      labelAr: z.string().min(1),
      by: Source,
    })
    .optional(),
  people: z.array(Handle),
  tags: z.array(z.string().min(1)),
  /** `YYYY-MM-DD`, or `YYYY-MM-DDTHH:MM` when a time was said. */
  when: z.strictObject({ value: z.string().min(1), by: Source }).optional(),
  /** `YYYY-MM-DD`. */
  due: z.strictObject({ value: z.string().min(1), by: Source }).optional(),
  /** On a `!status` line: the status its first words name. */
  status: ProjectStatus.optional(),
  hints: z.array(CaptureHint),
  /**
   * The name after a `#` that matches no project, when no project is set: "Create project
   * X?". Absent for a name that matches more than one project.
   */
  newProject: z.string().min(1).optional(),
});
export type CapturePreview = z.infer<typeof CapturePreview>;

/** An entry in today's list under the capture input, with its type's labels. */
export const TodayEntry = EntrySummary.extend({
  /** `label` and `label_ar` from types.yaml; a type not listed there shows its key. */
  typeLabel: z.strictObject({ label: z.string().min(1), labelAr: z.string().min(1) }),
  /** An open loop: its type is a loop and no entry resolves it yet, so `x` can resolve it. */
  open: z.boolean(),
});
export type TodayEntry = z.infer<typeof TodayEntry>;

/**
 * Today's entries for one project, or for the Inbox when `project` is absent. `name` is the
 * project's name, or its slug when it has no file.
 */
export const TodayGroup = z.strictObject({
  project: z.strictObject({ slug: Slug, name: z.string().min(1) }).optional(),
  entries: z.array(TodayEntry),
});
export type TodayGroup = z.infer<typeof TodayGroup>;

/** A path to an entry file, from the vault root: `entries/…/<name>.md`, never out of it. */
export const EntryPath = z
  .string()
  .max(1000)
  .regex(/^entries\/[^:]+\.md$/, "not an entry path")
  .refine((p) => !p.split("/").some((part) => part === ".." || part === "."), "not an entry path");

/** An entry brought back into the capture input to edit (ADR-0023 §4). */
export const EntryForEdit = z.strictObject({
  path: EntryPath,
  /** The file's hash as read; the edit is refused if the file changed since. */
  hash: z.string().min(1).nullable(),
  /** The body with the entry's fields written back as tokens. */
  text: z.string(),
});
export type EntryForEdit = z.infer<typeof EntryForEdit>;

/** A type `t` can change an entry to (ADR-0024): each type in types.yaml, never a system one. */
export const TypeChoice = z.strictObject({
  key: TypeKey,
  label: z.string().min(1),
  labelAr: z.string().min(1),
  letter: z.string().regex(/^[a-z]$/),
  /** An open loop until resolved. */
  loop: z.boolean(),
  /** Has a due date, so `d` changes it instead of when the entry happened. */
  due: z.boolean(),
});
export type TypeChoice = z.infer<typeof TypeChoice>;

/** A project `p` can move an entry to: each project not archived. */
export const ProjectChoice = z.strictObject({ slug: Slug, name: z.string().min(1) });
export type ProjectChoice = z.infer<typeof ProjectChoice>;

/** `HH:MM`, 24-hour. */
const ClockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "must be a time as HH:MM");

/** A local date read from words like "fri" or "أمس", with the time when one was said. */
export const ReadDate = z.strictObject({ date: DateOnly, time: ClockTime.optional() });
export type ReadDate = z.infer<typeof ReadDate>;

/** The one field `t`, `p` or `d` changes on a list entry (ADR-0024 §7 and its addendum). */
export const EntryChange = z.discriminatedUnion("field", [
  z.strictObject({ field: z.literal("type"), type: TypeKey }),
  /** `null` moves the entry to the Inbox. */
  z.strictObject({ field: z.literal("project"), project: Slug.nullable() }),
  /** Only on a type with a due date; `null` removes it. */
  z.strictObject({ field: z.literal("due"), due: DateOnly.nullable() }),
  /** When it happened. With no time, the entry keeps its clock time. */
  z.strictObject({ field: z.literal("occurred"), when: ReadDate }),
]);
export type EntryChange = z.infer<typeof EntryChange>;

/**
 * What `Ctrl/Cmd+Z` took back (ADR-0024 §5): a move to the trash, a `t`/`p`/`d` change, an
 * edit saved from the capture input, an `x`, or an `s`. `path` is the entry it gave back: the
 * one put back from the trash, changed back, or opened again. For `s`, `project` is the
 * project whose status went back to what it was.
 */
export const UndoneAction = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("trash"), path: EntryPath }),
  z.strictObject({
    action: z.literal("change"),
    field: z.enum(["type", "project", "due", "occurred"]),
    path: EntryPath,
  }),
  z.strictObject({ action: z.literal("edit"), path: EntryPath }),
  z.strictObject({ action: z.literal("resolve"), path: EntryPath }),
  z.strictObject({ action: z.literal("status"), project: Slug }),
]);
export type UndoneAction = z.infer<typeof UndoneAction>;

/**
 * The names the capture input suggests after `#`, `!` and `@` (ADR-0023 addendum, M1.7c):
 * the projects not archived, the types in types.yaml's order, and the people.
 */
export const Vocabulary = z.strictObject({
  projects: z.array(
    z.strictObject({ slug: Slug, name: z.string().min(1), aliases: z.array(z.string().min(1)) }),
  ),
  types: z.array(TypeChoice),
  people: z.array(
    z.strictObject({
      handle: Handle,
      name: z.string().min(1),
      aliases: z.array(z.string().min(1)),
    }),
  ),
});
export type Vocabulary = z.infer<typeof Vocabulary>;
