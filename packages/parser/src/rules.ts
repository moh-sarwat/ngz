// Rules (docs/SPEC.md "Capture & parsing", ADR-0010 §6, ADR-0012): the second parse stage. It
// reads the plain sentence the tokens stage left and finds a project named in it, a type from
// the `keywords` in types.yaml, and clear date phrases. Rules only fill a field when they are
// sure: two projects, two types or two dates named mean none. Nothing is cut from the text.
import { foldForSearch, stripArticle } from "@ngz/core";
import { type DateLocale, DEFAULT_DATE_LOCALE, type LocalDate, readDate } from "./dates.js";

/** What the rules need to know about the vault. Build it once, then run it often. */
export interface RuleContext {
  projects: readonly { slug: string; name: string; aliases?: readonly string[] | undefined }[];
  types: readonly { key: string; keywords?: readonly string[] | undefined }[];
  locale?: DateLocale | undefined;
}

export type RuleKind = "project" | "suggestion" | "type" | "when" | "due";

/** One thing the rules found, with its place in the text they read. */
export interface RuleMatch {
  /**
   * `project`: a project's slug, name or alias, as written. `suggestion`: a word one letter
   * off a project name; it never sets the project (ADR-0012 §1). `type`: a type keyword.
   * `when`: a clearly past date phrase. `due`: a date after a cue word ("by Thursday").
   */
  kind: RuleKind;
  /** Position in the text, in UTF-16 code units; `end` is exclusive. */
  start: number;
  end: number;
  /** A project slug, a type key, or the date read (`2026-12-02`, `2026-12-02T15:00`). */
  value: string;
  date?: LocalDate;
}

export interface RuleResult {
  matches: RuleMatch[];
  /** The one project named exactly; absent if none or more than one. */
  project?: string;
  /** The one project a near miss points to, when none was named exactly. Never applied. */
  suggestion?: string;
  /** The one type whose keywords appear; absent if none or more than one (ADR-0012 §2). */
  type?: string;
  /** The one clearly past date in the sentence (ADR-0012 §3). */
  when?: LocalDate;
  /** The one date after a cue word, `YYYY-MM-DD`. Applied only to types with a due date. */
  due?: string;
}

/** Words as search sees them: runs of letters, digits and combining marks (ADR-0008). */
const WORD = /[\p{L}\p{N}\p{M}]+/gu;
/** `@mention` words belong to a person, never to a project or a keyword. */
const MENTION = /(?<![^\s([{"'«“‘،,;])@[\p{L}\p{N}\p{M}_-]+/gu;
/** Arabic conjunctions and prepositions joined to a word: "وأطلس", "لأطلس". */
const JOINED = /^[وفبلك](?=[ء-ي]{3})/;
/** A near miss needs a name this long, so short words don't suggest projects. */
const FUZZY_MIN = 5;

/** Words that may start a past date phrase, folded. Arabic is read by NGZ's rules, cheaply. */
const PAST_START = new Set(
  [
    "yesterday",
    "امس البارحه مبارح امبارح اول قبل الاسبوع يوم",
    "الاحد الاثنين الاتنين الثلاثاء الثلاثا الاربعاء الاربعا الخميس الجمعه السبت",
  ]
    .join(" ")
    .split(" "),
);
/**
 * English starters other than "yesterday" are common words, and reading them costs a call to
 * chrono-node, so they are read only when "ago" follows ("a week ago") or, after "last", a
 * word that makes a date ("last Tuesday").
 */
const COUNT_START = new Set("a an one two three four five six seven eight nine ten".split(" "));
const AFTER_LAST = new Set(
  "night week month year mon monday tue tues tuesday wed weds wednesday thu thur thurs thursday fri friday sat saturday sun sunday".split(
    " ",
  ),
);
/** A phrase sets `occurred` only if one of its words says "past" plainly. */
const PAST_WORD = new Set(
  "yesterday ago last امس البارحه مبارح امبارح قبل الماضي السابق فات".split(" "),
);
/** Cue words before a due date: "by Thursday", "بحلول الخميس". */
const DUE_CUE = new Set("by before due until till بحلول قبل حتي لغايه".split(" "));
/** Filler between a cue and its date: "due on Thursday". */
const DUE_FILLER = new Set(["on"]);

interface Word {
  start: number;
  end: number;
  /** Folded, without the Arabic article. */
  key: string;
  /** Also without a joined و ف ب ل ك, when there is one. */
  alt?: string;
}

interface Phrase {
  words: string[];
  value: string;
}

/** Folded word keys for matching names and keywords, same on both sides. */
function wordKeys(text: string): string[] {
  return (foldForSearch(text).match(WORD) ?? []).map(stripArticle);
}

/** The words of `text` with their places, `@mentions` left out. */
function wordsOf(text: string): Word[] {
  const mentions = [...text.matchAll(MENTION)].map((m) => [m.index, m.index + m[0].length]);
  const words: Word[] = [];
  for (const m of text.matchAll(WORD)) {
    const start = m.index;
    if (mentions.some(([s = 0, e = 0]) => start >= s && start < e)) continue;
    const folded = foldForSearch(m[0]);
    const key = stripArticle(folded);
    const word: Word = { start, end: start + m[0].length, key };
    if (key === folded && JOINED.test(folded)) word.alt = stripArticle(folded.slice(1));
    words.push(word);
  }
  return words;
}

/**
 * A table of phrases by their first word. A phrase claimed by two values maps to null
 * (ambiguous), unless one of them claimed it first with `priority`.
 */
class PhraseTable {
  private readonly byFirst = new Map<string, Phrase[]>();
  private readonly owner = new Map<string, string | null>();
  private readonly priority = new Set<string>();
  /**
   * Phrases by each spelling with one letter removed, and by itself, for near misses: two
   * words one edit apart always share such a spelling ("atlsa" and "atlas" share "atla").
   */
  readonly byDeletion = new Map<string, Phrase[]>();
  maxWords = 0;

  add(text: string, value: string, priority = false): void {
    const words = wordKeys(text);
    if (words.length === 0) return;
    const joined = words.join(" ");
    const had = this.owner.get(joined);
    if (had === undefined) {
      this.owner.set(joined, value);
      if (priority) this.priority.add(joined);
      const phrase = { words, value: joined };
      const list = this.byFirst.get(words[0] as string) ?? [];
      list.push(phrase);
      list.sort((a, b) => b.words.length - a.words.length); // longest first
      this.byFirst.set(words[0] as string, list);
      if (joined.length >= FUZZY_MIN) {
        for (const key of deletions(joined)) {
          const near = this.byDeletion.get(key);
          if (near === undefined) this.byDeletion.set(key, [phrase]);
          else near.push(phrase);
        }
      }
      this.maxWords = Math.max(this.maxWords, words.length);
    } else if (had !== value && !this.priority.has(joined)) {
      this.owner.set(joined, null);
    }
  }

  /** What the phrase names: a value, null if ambiguous, undefined if unknown. */
  valueOf(phrase: Phrase): string | null | undefined {
    return this.owner.get(phrase.value);
  }

  /** The longest phrase starting at word `i`, and how many words it spans. */
  matchAt(words: readonly Word[], i: number): { value: string | null; length: number } | undefined {
    const first = words[i] as Word;
    for (const head of first.alt === undefined ? [first.key] : [first.key, first.alt]) {
      for (const phrase of this.byFirst.get(head) ?? []) {
        const n = phrase.words.length;
        if (i + n > words.length) continue;
        let same = true;
        for (let k = 1; k < n && same; k++) same = words[i + k]?.key === phrase.words[k];
        if (same) return { value: this.valueOf(phrase) ?? null, length: n };
      }
    }
    return undefined;
  }
}

/** `s` itself and every spelling of it with one letter removed. */
function deletions(s: string): Set<string> {
  const out = new Set([s]);
  for (let i = 0; i < s.length; i++) out.add(s.slice(0, i) + s.slice(i + 1));
  return out;
}

/** True if `a` and `b` differ by at most one letter added, removed, changed or swapped. */
export function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return short.slice(i) === long.slice(i + 1);
}

/** The one value in `values`, or undefined if there are none or several. */
function only<T>(values: readonly T[], same: (a: T, b: T) => boolean = (a, b) => a === b) {
  const first = values[0];
  return first !== undefined && values.every((v) => same(v, first)) ? first : undefined;
}

const sameDate = (a: LocalDate, b: LocalDate) => a.date === b.date && a.time === b.time;
const dateValue = (d: LocalDate) => (d.time === undefined ? d.date : `${d.date}T${d.time}`);

/** Prebuilt tables; running the rules then costs a few lookups per word. */
export function createRules(context: RuleContext): (text: string, now?: Date) => RuleResult {
  const projects = new PhraseTable();
  // Slugs first: a slug beats another project's name or alias (ADR-0010 §3).
  for (const p of context.projects) projects.add(p.slug, p.slug, true);
  for (const p of context.projects) {
    projects.add(p.name, p.slug);
    for (const alias of p.aliases ?? []) projects.add(alias, p.slug);
  }
  const keywords = new PhraseTable();
  for (const t of context.types) for (const k of t.keywords ?? []) keywords.add(k, t.key);
  const locale = context.locale ?? DEFAULT_DATE_LOCALE;

  return (text, now = new Date()) => {
    const words = wordsOf(text);
    const matches: RuleMatch[] = [];
    const span = (from: number, n: number) => ({
      start: (words[from] as Word).start,
      end: (words[from + n - 1] as Word).end,
    });

    // Projects named exactly, then near misses among the words left over.
    const named = new Array<boolean>(words.length).fill(false);
    for (let i = 0; i < words.length; i++) {
      const found = projects.matchAt(words, i);
      if (found === undefined) continue;
      named.fill(true, i, i + found.length);
      if (found.value !== null) {
        matches.push({ kind: "project", ...span(i, found.length), value: found.value });
      }
      i += found.length - 1;
    }
    const project = only(matches.map((m) => m.value)); // only project matches so far
    if (matches.length === 0) {
      matches.push(...nearMisses(words, named, projects, span));
    }
    const suggestion = only(matches.filter((m) => m.kind === "suggestion").map((m) => m.value));

    // Type keywords.
    const typeMatches: RuleMatch[] = [];
    for (let i = 0; i < words.length; i++) {
      const found = keywords.matchAt(words, i);
      if (found === undefined || found.value === null) continue;
      typeMatches.push({ kind: "type", ...span(i, found.length), value: found.value });
      i += found.length - 1;
    }
    matches.push(...typeMatches);
    const type = only(typeMatches.map((m) => m.value));

    // Dates in the sentence.
    const dates = sentenceDates(text, words, now, locale);
    matches.push(...dates);
    const when = only(
      dates.flatMap((m) => (m.kind === "when" && m.date !== undefined ? [m.date] : [])),
      sameDate,
    );
    const due = only(dates.filter((m) => m.kind === "due").map((m) => m.value));

    matches.sort((a, b) => a.start - b.start);
    const result: RuleResult = { matches };
    if (project !== undefined) result.project = project;
    else if (suggestion !== undefined) result.suggestion = suggestion;
    if (type !== undefined) result.type = type;
    if (when !== undefined) result.when = when;
    if (due !== undefined) result.due = due;
    return result;
  };
}

/** Windows of words one letter off a project name of `FUZZY_MIN` letters or more. */
function nearMisses(
  words: readonly Word[],
  named: readonly boolean[],
  projects: PhraseTable,
  span: (from: number, n: number) => { start: number; end: number },
): RuleMatch[] {
  const found: RuleMatch[] = [];
  for (let i = 0; i < words.length; i++) {
    for (let n = Math.min(projects.maxWords, words.length - i); n >= 1; n--) {
      if (named.slice(i, i + n).some(Boolean)) continue;
      const window = words
        .slice(i, i + n)
        .map((w) => w.key)
        .join(" ");
      if (window.length < FUZZY_MIN - 1) continue;
      const hits = new Set<string>();
      for (const key of deletions(window)) {
        for (const phrase of projects.byDeletion.get(key) ?? []) {
          if (!withinOneEdit(window, phrase.value)) continue;
          const value = projects.valueOf(phrase);
          if (value !== null && value !== undefined) hits.add(value);
        }
      }
      // Near two projects at once: no suggestion from here.
      const hit = hits.size === 1 ? [...hits][0] : undefined;
      if (hit !== undefined) {
        found.push({ kind: "suggestion", ...span(i, n), value: hit });
        i += n - 1;
        break;
      }
    }
  }
  return found;
}

/**
 * Clear date phrases (ADR-0012 §3): past words ("yesterday", "2 days ago", "last Tuesday",
 * "أمس", "الأسبوع الماضي") for `when`, and a date after a cue word ("by Thursday",
 * "بحلول الخميس") for `due`. A bare "Monday" or "28/11" is left as text.
 */
function sentenceDates(
  text: string,
  words: readonly Word[],
  now: Date,
  locale: DateLocale,
): RuleMatch[] {
  const found: RuleMatch[] = [];
  const pad = (n: number) => String(n).padStart(2, "0");
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  /** Only spaces between two words: a cue and its date are one phrase. */
  const adjacent = (a: Word, b: Word | undefined): b is Word =>
    b !== undefined && /^[ \t]+$/.test(text.slice(a.end, b.start));
  let after = 0; // text already read as a date
  for (let i = 0; i < words.length; i++) {
    const word = words[i] as Word;
    if (word.start < after) continue;
    const folded = foldForSearch(text.slice(word.start, word.end));
    const counted = COUNT_START.has(folded) || /^\d+$/.test(folded);
    const worthReading =
      counted || folded === "last"
        ? counted
          ? words.slice(i + 1, i + 4).some((w) => w.key === "ago")
          : AFTER_LAST.has(words[i + 1]?.key ?? "")
        : PAST_START.has(folded);
    if (worthReading) {
      const read = readDate(text, word.start, "past", now, locale);
      const said = read && (foldForSearch(text.slice(word.start, read.end)).match(WORD) ?? []);
      if (read !== undefined && read.value.date < today && said?.some((w) => PAST_WORD.has(w))) {
        const value = dateValue(read.value);
        found.push({ kind: "when", start: word.start, end: read.end, value, date: read.value });
        after = read.end;
        continue;
      }
    }
    if (DUE_CUE.has(folded)) {
      let next = words[i + 1];
      if (adjacent(word, next) && DUE_FILLER.has(next.key)) {
        const filler = next;
        next = words[i + 2];
        if (!adjacent(filler, next)) continue;
      } else if (!adjacent(word, next)) {
        continue;
      }
      const read = readDate(text, next.start, "future", now, locale);
      if (read === undefined || read.value.date < today) continue;
      found.push({
        kind: "due",
        start: word.start,
        end: read.end,
        value: read.value.date,
        date: { date: read.value.date },
      });
      after = read.end;
    }
  }
  return found;
}
