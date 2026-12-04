// The short name (slug) filled in from a project's name on the first-run screen (ADR-0022,
// decision 7). Only a name written in Latin letters gives one: accents are dropped
// ("Café" → "cafe"); a name with Arabic or any other letters gives none, for the user to type,
// since a slug is never guessed from Arabic (ADR-0015).
import { Slug } from "@ngz/contracts";

const MAX = 40;

/** The slug for `name`, or "" when none can be filled in. */
export function suggestSlug(name: string): string {
  const plain = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  if (/[^\P{L}a-z]/u.test(plain)) return "";
  let slug = plain.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (slug.length > MAX) {
    const cut = slug.slice(0, MAX + 1);
    const lastHyphen = cut.lastIndexOf("-");
    slug = (lastHyphen > 0 ? cut.slice(0, lastHyphen) : cut.slice(0, MAX)).replace(/-+$/, "");
  }
  return slug;
}

/** Whether `slug` can name a project. */
export function isSlug(slug: string): boolean {
  return Slug.safeParse(slug).success;
}
