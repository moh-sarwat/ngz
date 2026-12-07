// Project frontmatter, projects/<slug>.md (docs/VAULT_FORMAT.md §4).
import { z } from "zod";
import { Handle, Slug, withEmptyOptionals } from "./primitives.js";
import type { VaultFormat } from "./vault-config.js";

/** The newest project file version (`v`) this build reads and writes. */
export const PROJECT_VERSION = 2;

/** Known keys in the order NGZ appends them when it writes a new key (§2). */
export const PROJECT_KEY_ORDER = [
  "v",
  "slug",
  "name",
  "aliases",
  "owner",
  "archived",
  "importance",
  "related",
] as const;

/** How much a project matters (ADR-0027 §1); absent means `normal`. */
export const Importance = z.enum(["high", "normal", "low"]);
export type Importance = z.infer<typeof Importance>;

/**
 * A project file's frontmatter. Unknown keys are kept. That `slug` equals the file name
 * stem is a cross-file check made by core, not here. `importance` and `related` came with
 * format 2; they are read from a `v: 1` file too, but NGZ writes them only at `v: 2`.
 * A `related` slug with no project file, or the project's own slug, is ignored, not refused.
 */
export const ProjectFrontmatter = withEmptyOptionals(
  ["aliases", "owner", "archived", "importance", "related"],
  z.looseObject({
    v: z.union([z.literal(1), z.literal(PROJECT_VERSION)]),
    slug: Slug,
    name: z.string().min(1),
    aliases: z.array(z.string().min(1)).optional(),
    owner: Handle.optional(),
    archived: z.boolean().optional(),
    importance: Importance.optional(),
    related: z.array(Slug).optional(),
  }),
);
export type ProjectFrontmatter = z.infer<typeof ProjectFrontmatter>;

/** The `v` a new project file gets in a vault of this format: a format 1 vault stays at 1. */
export function projectVersionFor(format: VaultFormat): ProjectFrontmatter["v"] {
  return format >= 2 ? PROJECT_VERSION : 1;
}
