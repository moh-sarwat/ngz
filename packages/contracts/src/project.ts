// Project frontmatter, projects/<slug>.md (docs/VAULT_FORMAT.md §4).
import { z } from "zod";
import { Handle, Slug, withEmptyOptionals } from "./primitives.js";

/** Known keys in the order NGZ appends them when it writes a new key (§2). */
export const PROJECT_KEY_ORDER = ["v", "slug", "name", "aliases", "owner", "archived"] as const;

/**
 * A project file's frontmatter. Unknown keys are kept. That `slug` equals the file name
 * stem is a cross-file check made by core, not here.
 */
export const ProjectFrontmatter = withEmptyOptionals(
  ["aliases", "owner", "archived"],
  z.looseObject({
    v: z.literal(1),
    slug: Slug,
    name: z.string().min(1),
    aliases: z.array(z.string().min(1)).optional(),
    owner: Handle.optional(),
    archived: z.boolean().optional(),
  }),
);
export type ProjectFrontmatter = z.infer<typeof ProjectFrontmatter>;
