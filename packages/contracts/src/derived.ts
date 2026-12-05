// Derived state (docs/VAULT_FORMAT.md §7): open loops, project status and the Inbox. Never
// stored in vault files; core works it out from the index and returns these shapes.
import { z } from "zod";
import { ProjectStatus } from "./entry.js";
import { DateOnly, Handle, Slug, Tag, Timestamp, Ulid } from "./primitives.js";

/** An entry as lists show it: one line, expandable. */
export const EntrySummary = z.object({
  /** Path from the vault root, `/` separators. */
  path: z.string().min(1),
  id: Ulid,
  type: z.string().min(1),
  project: Slug.optional(),
  occurred: Timestamp,
  /** When it was logged. */
  created: Timestamp,
  people: z.array(Handle),
  owner: Handle.optional(),
  due: DateOnly.optional(),
  tags: z.array(Tag),
  body: z.string(),
});
export type EntrySummary = z.infer<typeof EntrySummary>;

/** A project's status: its latest `status` entry's value, or `unset` when it has none. */
export const DerivedStatus = z.union([ProjectStatus, z.literal("unset")]);
export type DerivedStatus = z.infer<typeof DerivedStatus>;

/** One project file with its derived status. */
export const ProjectState = z.object({
  /** Path of the project file. */
  path: z.string().min(1),
  slug: Slug,
  name: z.string().min(1),
  archived: z.boolean(),
  status: DerivedStatus,
  /** The `status` entry that set it; absent when `unset`. */
  statusEntry: EntrySummary.optional(),
});
export type ProjectState = z.infer<typeof ProjectState>;
