// The timeline's filter (ADR-0026 §1 and addendum, M1.10b): the same `#project !type @person`
// tokens as the capture input. Several of one kind mean any of them; different kinds must all
// match. A token is known by a slug, handle or type key, or a name, alias or type letter,
// ignoring case and diacritics. What can't be used is left out of the filter and named in a
// note, so a half-typed `#atl` never empties the list.
import type { TodayEntry, Vocabulary } from "@ngz/contracts";
import type { TypedToken } from "../capture/suggestions.js";
import { fold } from "../text-fold.js";

export interface TimelineFilter {
  readonly projects: ReadonlySet<string>;
  readonly types: ReadonlySet<string>;
  readonly people: ReadonlySet<string>;
}

/** Something typed that the filter leaves out. */
export type FilterNote =
  | { readonly kind: "project" | "type" | "person"; readonly raw: string }
  /** Words without `#`, `!` or `@`: search (`/`) finds those. */
  | { readonly kind: "words"; readonly raw: string };

export interface ReadFilter {
  readonly filter: TimelineFilter;
  readonly notes: readonly FilterNote[];
}

/**
 * The names the filter knows: the vocabulary, and whatever the entries themselves use that
 * it lacks (an archived project, the `status` and `resolution` types, a person not in
 * people.yaml). An added type has no letter.
 */
export function filterWords(
  words: Vocabulary | undefined,
  entries: readonly TodayEntry[],
): Vocabulary {
  const projects = [...(words?.projects ?? [])];
  const types = [...(words?.types ?? [])];
  const people = [...(words?.people ?? [])];
  const slugs = new Set(projects.map((p) => p.slug));
  const keys = new Set(types.map((t) => t.key));
  const handles = new Set(people.map((p) => p.handle));
  for (const e of entries) {
    if (e.project !== undefined && !slugs.has(e.project)) {
      slugs.add(e.project);
      projects.push({ slug: e.project, name: e.project, aliases: [] });
    }
    if (!keys.has(e.type)) {
      keys.add(e.type);
      const { label, labelAr } = e.typeLabel;
      types.push({ key: e.type, label, labelAr, letter: "", loop: false, due: false });
    }
    for (const h of e.owner === undefined ? e.people : [...e.people, e.owner]) {
      if (handles.has(h)) continue;
      handles.add(h);
      people.push({ handle: h, name: h, aliases: [] });
    }
  }
  return { projects, types, people };
}

const known = (query: string, names: readonly string[]) =>
  names.some((n) => n !== "" && fold(n) === query);

/**
 * Reads the filter box. `typing` is the token the cursor is in while the box has focus: it is
 * used if it already names something, and not noted if it doesn't, as it is still being typed.
 */
export function readFilter(text: string, words: Vocabulary, typing?: TypedToken): ReadFilter {
  const projects = new Set<string>();
  const types = new Set<string>();
  const people = new Set<string>();
  const notes: FilterNote[] = [];
  const plain: string[] = [];
  for (const match of text.matchAll(/\S+/gu)) {
    const raw = match[0];
    const sign = raw[0];
    const query = fold(raw.slice(1));
    const beingTyped = typing !== undefined && match.index === typing.start;
    if (sign !== "#" && sign !== "!" && sign !== "@") {
      plain.push(raw);
      continue;
    }
    // A sign alone is a token just begun.
    if (query === "") continue;
    let found: string | undefined;
    let kind: "project" | "type" | "person";
    if (sign === "#") {
      kind = "project";
      found = words.projects.find((p) => known(query, [p.slug, p.name, ...p.aliases]))?.slug;
      if (found !== undefined) projects.add(found);
    } else if (sign === "!") {
      kind = "type";
      found = words.types.find((t) => known(query, [t.key, t.letter, t.label, t.labelAr]))?.key;
      if (found !== undefined) types.add(found);
    } else {
      kind = "person";
      found = words.people.find((p) => known(query, [p.handle, p.name, ...p.aliases]))?.handle;
      if (found !== undefined) people.add(found);
    }
    if (found === undefined && !beingTyped) notes.push({ kind, raw });
  }
  if (plain.length > 0) notes.push({ kind: "words", raw: plain.join(" ") });
  return { filter: { projects, types, people }, notes };
}

/** True when the filter leaves nothing out. */
export const isEmptyFilter = (f: TimelineFilter) =>
  f.projects.size === 0 && f.types.size === 0 && f.people.size === 0;

/** Whether the entry passes: any of each kind named, every kind named. */
export function matchesFilter(entry: TodayEntry, f: TimelineFilter): boolean {
  if (f.projects.size > 0 && (entry.project === undefined || !f.projects.has(entry.project))) {
    return false;
  }
  if (f.types.size > 0 && !f.types.has(entry.type)) return false;
  if (f.people.size > 0) {
    const named = entry.owner === undefined ? entry.people : [...entry.people, entry.owner];
    if (!named.some((h) => f.people.has(h))) return false;
  }
  return true;
}
