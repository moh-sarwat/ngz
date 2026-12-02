// Value-level rules shared by the vault file schemas (docs/VAULT_FORMAT.md).
import { z } from "zod";

/** Crockford base32 ULID: 26 chars, no I, L, O, U; the first char is 0–7. */
export const Ulid = z
  .string()
  .regex(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/, "must be a 26-character ULID");
export type Ulid = z.infer<typeof Ulid>;

/** Lowercase words joined by single hyphens; used by project slugs and people handles. */
const kebab = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Project slug (§4): kebab-case, at most 40 characters. */
export const Slug = z
  .string()
  .max(40, "must be at most 40 characters")
  .regex(kebab, "must be lowercase a-z, 0-9 and single hyphens");
export type Slug = z.infer<typeof Slug>;

/** Person handle (§5): kebab-case. */
export const Handle = z.string().regex(kebab, "must be lowercase a-z, 0-9 and single hyphens");
export type Handle = z.infer<typeof Handle>;

/** Entry tag (§3): lowercase `[a-z0-9-]`. */
export const Tag = z.string().regex(/^[a-z0-9-]+$/, "must be lowercase a-z, 0-9 and hyphens");
export type Tag = z.infer<typeof Tag>;

/**
 * ISO 8601 timestamp with a UTC offset (§2), e.g. `2026-12-02T14:20:00+03:00` or `...Z`.
 * Kept as the string written in the file so the offset survives a round trip.
 */
export const Timestamp = z.iso.datetime({
  offset: true,
  message: "must be an ISO 8601 timestamp with a UTC offset",
});
export type Timestamp = z.infer<typeof Timestamp>;

/** Calendar date without time (§2), `YYYY-MM-DD`. */
export const DateOnly = z.iso.date({ message: "must be a date as YYYY-MM-DD" });
export type DateOnly = z.infer<typeof DateOnly>;

/**
 * Lets a hand-edited file leave an optional key empty (`project:` parses as null) without
 * becoming a Problem: the null is dropped before validation, as if the key were absent.
 * Unknown keys are left untouched.
 */
export function withEmptyOptionals<T extends z.ZodType>(
  optionalKeys: readonly string[],
  schema: T,
) {
  return z.preprocess((input) => {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return input;
    const out: Record<string, unknown> = { ...input };
    for (const key of optionalKeys) if (out[key] === null) delete out[key];
    return out;
  }, schema);
}

/** Adds an issue for each value that appears more than once, at `path[index]`. */
export function checkUnique(
  ctx: z.RefinementCtx,
  values: readonly unknown[],
  label: string,
  pathOf: (index: number) => (string | number)[],
): void {
  const seen = new Set<unknown>();
  values.forEach((value, index) => {
    if (value === undefined) return;
    if (seen.has(value)) {
      ctx.addIssue({
        code: "custom",
        message: `duplicate ${label} "${String(value)}"`,
        path: pathOf(index),
      });
    }
    seen.add(value);
  });
}
