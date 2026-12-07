// Entry frontmatter, entries/YYYY/MM/<file>.md (docs/VAULT_FORMAT.md §3).
import { z } from "zod";
import { DateOnly, Handle, Slug, Tag, Timestamp, Ulid, withEmptyOptionals } from "./primitives.js";

/** Known keys in the order NGZ appends them when it writes a new key (§2). */
/** The newest entry file version (`v`) this build reads and writes; format 2 left it at 1. */
export const ENTRY_VERSION = 1;

export const ENTRY_KEY_ORDER = [
  "v",
  "id",
  "type",
  "project",
  "occurred",
  "created",
  "edited",
  "people",
  "owner",
  "due",
  "resolves",
  "meeting",
  "status",
  "tags",
  "source",
  "parse",
] as const;

export const ProjectStatus = z.enum(["on-track", "at-risk", "blocked", "paused", "done"]);
export type ProjectStatus = z.infer<typeof ProjectStatus>;

export const EntrySource = z.enum(["typed", "quick", "mom", "cli", "import"]);
export type EntrySource = z.infer<typeof EntrySource>;

/** How an entry's type and fields were worked out. Unknown keys are kept. */
export const ParseInfo = withEmptyOptionals(
  ["model", "confidence"],
  z.looseObject({
    by: z.enum(["tokens", "rules", "llm", "user"]),
    model: z.string().min(1).optional(),
    confidence: z.number().min(0).max(1).optional(),
    reviewed: z.boolean(),
  }),
);
export type ParseInfo = z.infer<typeof ParseInfo>;

const optionalKeys = [
  "project",
  "edited",
  "people",
  "owner",
  "due",
  "resolves",
  "meeting",
  "status",
  "tags",
  "parse",
] as const;

/**
 * An entry file's frontmatter. Unknown keys are kept.
 *
 * Checks that need other files (the type exists in types.yaml, the project file exists,
 * handles are in people.yaml, `owner`/`due` are allowed by the type) are made by core and
 * reported as Problems; this schema checks one file on its own.
 */
export const EntryFrontmatter = withEmptyOptionals(
  optionalKeys,
  z
    .looseObject({
      v: z.literal(ENTRY_VERSION),
      id: Ulid,
      type: z.string().min(1),
      project: Slug.optional(),
      occurred: Timestamp,
      created: Timestamp,
      edited: Timestamp.optional(),
      people: z.array(Handle).optional(),
      owner: Handle.optional(),
      due: DateOnly.optional(),
      resolves: Ulid.optional(),
      meeting: Ulid.optional(),
      status: ProjectStatus.optional(),
      tags: z.array(Tag).optional(),
      source: EntrySource,
      parse: ParseInfo.optional(),
    })
    .superRefine((e, ctx) => {
      if (e.type === "status" && e.status === undefined) {
        ctx.addIssue({
          code: "custom",
          message: "a status entry needs a status",
          path: ["status"],
        });
      }
      if (e.type !== "status" && e.status !== undefined) {
        ctx.addIssue({
          code: "custom",
          message: "only status entries carry a status",
          path: ["status"],
        });
      }
      if (e.type === "resolution" && e.resolves === undefined) {
        ctx.addIssue({
          code: "custom",
          message: "a resolution entry needs resolves",
          path: ["resolves"],
        });
      }
      if (e.resolves !== undefined && e.resolves === e.id) {
        ctx.addIssue({
          code: "custom",
          message: "an entry cannot resolve itself",
          path: ["resolves"],
        });
      }
    }),
);
export type EntryFrontmatter = z.infer<typeof EntryFrontmatter>;
