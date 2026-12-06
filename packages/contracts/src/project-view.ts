// What the project screen shows (docs/SPEC.md "UX & keyboard", ADR-0025): the projects for
// the `g p` picker, and one project's status card and timeline.
import { z } from "zod";
import { TodayEntry } from "./capture.js";
import { DerivedStatus } from "./derived.js";
import { Slug, Timestamp } from "./primitives.js";

/** A project the `g p` picker offers (one not archived), or the palette (archived ones too). */
export const ProjectListItem = z.strictObject({
  slug: Slug,
  name: z.string().min(1),
  /** Matched by the filter too. */
  aliases: z.array(z.string().min(1)),
  status: DerivedStatus,
  /** When its newest entry was logged; absent when it has none. */
  lastLogged: Timestamp.optional(),
  /** Present, and true, only for an archived project (listed only when asked for). */
  archived: z.literal(true).optional(),
});
export type ProjectListItem = z.infer<typeof ProjectListItem>;

/** How many open loops of one type a project has. */
export const LoopCount = z.strictObject({
  type: z.string().min(1),
  label: z.string().min(1),
  labelAr: z.string().min(1),
  count: z.number().int().positive(),
});
export type LoopCount = z.infer<typeof LoopCount>;

/** One project's status card and timeline (ADR-0025 §2, §6). */
export const ProjectView = z.strictObject({
  project: z.strictObject({ slug: Slug, name: z.string().min(1), archived: z.boolean() }),
  status: DerivedStatus,
  /** The `status` entry that set the status; absent when it is `unset`. */
  statusEntry: TodayEntry.optional(),
  /** Open loops counted by type, in types.yaml's order; types with none left out. */
  loops: z.array(LoopCount),
  /**
   * Open loops whose type has a due date: soonest due first, those with none last, then the
   * oldest first.
   */
  nextActions: z.array(TodayEntry),
  /** The five newest `decision` entries by when they happened. */
  decisions: z.array(TodayEntry),
  /** Every entry of the project, newest first by when it happened. */
  timeline: z.array(TodayEntry),
});
export type ProjectView = z.infer<typeof ProjectView>;
