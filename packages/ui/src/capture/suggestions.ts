// What the capture input suggests while a token is typed (ADR-0023 addendum, M1.7c): after
// `#` the projects, after `!` the types and the five statuses, after `@` the people. A name,
// alias, key or letter matches, ignoring case and diacritics. Choosing one puts the token in
// the text, as if it had been typed whole.
import type { ProjectStatus, UiLanguage, Vocabulary } from "@ngz/contracts";
import { fold } from "../text-fold.js";

/** The token being typed: from its sign to the end of its word. */
export interface TypedToken {
  readonly sign: "#" | "!" | "@";
  /** What follows the sign, up to the cursor. */
  readonly query: string;
  /** Where the token starts (its sign) and ends (the next space, or the end), in the text. */
  readonly start: number;
  readonly end: number;
}

export interface Suggestion {
  /** Unique in a list. */
  readonly id: string;
  /** What goes into the text, e.g. `#atlas`, `!decision`, `!status at-risk`. */
  readonly token: string;
  /** The name shown beside it, in the app's language. */
  readonly label: string;
}

const SIGNS = new Set(["#", "!", "@"]);
const SPACE = /\s/u;
const MAX = 8;

export const STATUSES: readonly ProjectStatus[] = [
  "on-track",
  "at-risk",
  "blocked",
  "paused",
  "done",
];

/** The token the cursor is in, if its word starts with `#`, `!` or `@`. */
export function tokenAt(text: string, cursor: number): TypedToken | undefined {
  let start = cursor;
  while (start > 0 && !SPACE.test(text[start - 1] ?? "")) start--;
  const sign = text[start];
  if (sign === undefined || !SIGNS.has(sign) || start === cursor) return undefined;
  let end = cursor;
  while (end < text.length && !SPACE.test(text[end] ?? "")) end++;
  return { sign: sign as TypedToken["sign"], query: text.slice(start + 1, cursor), start, end };
}

/**
 * How well `query` matches: 0 an exact key, slug, handle or letter; 1 the start of a name;
 * 2 inside one, from two letters; undefined no match. An empty query matches all at 1.
 */
function score(
  query: string,
  exact: readonly string[],
  names: readonly string[],
): number | undefined {
  if (query === "") return 1;
  if (exact.some((e) => fold(e) === query)) return 0;
  const folded = [...exact, ...names].map(fold);
  if (folded.some((n) => n.startsWith(query) || n.split(/\s+/u).some((w) => w.startsWith(query)))) {
    return 1;
  }
  // One letter inside a word matches too much ("d" in "blocked"): only the start counts then.
  return query.length > 1 && folded.some((n) => n.includes(query)) ? 2 : undefined;
}

/**
 * Suggestions for the token, best first, at most eight. `statuses: false` leaves out the
 * `!status at-risk` choices, for the timeline's filter, where a status sets nothing.
 */
export function suggest(
  words: Vocabulary,
  token: TypedToken,
  language: UiLanguage,
  statusLabel: (status: ProjectStatus) => string,
  { statuses = true }: { statuses?: boolean } = {},
): Suggestion[] {
  const query = fold(token.query);
  const found: Array<Suggestion & { score: number; order: number }> = [];
  const add = (s: Suggestion, at: number | undefined) => {
    if (at !== undefined) found.push({ ...s, score: at, order: found.length });
  };
  if (token.sign === "#") {
    for (const p of words.projects) {
      add(
        { id: p.slug, token: `#${p.slug}`, label: p.name },
        score(query, [p.slug], [p.name, ...p.aliases]),
      );
    }
  } else if (token.sign === "@") {
    for (const p of words.people) {
      add(
        { id: p.handle, token: `@${p.handle}`, label: p.name },
        score(query, [p.handle], [p.name, ...p.aliases]),
      );
    }
  } else {
    for (const t of words.types) {
      const label = language === "ar" ? t.labelAr : t.label;
      add(
        { id: t.key, token: `!${t.key}`, label },
        score(query, t.letter === "" ? [t.key] : [t.key, t.letter], [t.label, t.labelAr]),
      );
    }
    // The statuses come after the types: `!status at-risk` sets the project's status.
    for (const s of statuses ? STATUSES : []) {
      const label = statusLabel(s);
      add(
        { id: `status:${s}`, token: `!status ${s}`, label },
        score(query, [], ["status", s, label]),
      );
    }
  }
  return found
    .sort((a, b) => a.score - b.score || a.order - b.order)
    .slice(0, MAX)
    .map(({ id, token: text, label }) => ({ id, token: text, label }));
}

/** The text with the token replaced by the suggestion and one space after it, and the cursor. */
export function insert(
  text: string,
  token: TypedToken,
  suggestion: Suggestion,
): { text: string; cursor: number } {
  const after = text.slice(token.end);
  const spaced = after.startsWith(" ") || after.startsWith("\n") ? after : ` ${after}`;
  const next = `${text.slice(0, token.start)}${suggestion.token}${spaced}`;
  return { text: next, cursor: token.start + suggestion.token.length + 1 };
}
