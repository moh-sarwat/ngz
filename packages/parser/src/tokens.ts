// Inline tokens (docs/SPEC.md "Capture & parsing", ADR-0010): the first parse stage, run on
// every keystroke. It finds `#project`, `!type`, `@person`, `+tag`, `^when` and `due:when`,
// resolves the names against the vault, and returns the text with the used tokens removed.
// Reading the dates of `^` and `due:` is the dates stage (M0.6b); here they are kept raw.
import { SYSTEM_TYPES } from "@ngz/contracts";
import { foldForSearch } from "@ngz/core";

/** What the tokenizer needs to know about the vault. Build it once, then tokenize often. */
export interface TokenContext {
  projects: readonly { slug: string; name: string; aliases?: readonly string[] | undefined }[];
  types: readonly {
    key: string;
    letter: string;
    label: string;
    label_ar: string;
  }[];
  people: readonly { handle: string; aliases?: readonly string[] | undefined }[];
}

export type TokenKind = "project" | "type" | "person" | "tag" | "when" | "due";

export interface Token {
  kind: TokenKind;
  /** The token as typed, sigil included: `#Atlas`, `due:thu`. */
  raw: string;
  /** Position in the input, in UTF-16 code units; `end` is exclusive. */
  start: number;
  end: number;
  /**
   * What it names: a project slug, a type key, a handle, a tag, or the date text of `^` and
   * `due:` (unread until the dates stage). Absent when the name is unknown or ambiguous.
   */
  value?: string;
  /**
   * True when the value went into a field. Only used tokens leave the text; an unknown name,
   * or a second project or type, stays where it was typed (ADR-0010).
   */
  used: boolean;
}

export interface TokenResult {
  tokens: Token[];
  /** The input without the used tokens; `@mentions` always stay. */
  text: string;
  project?: string;
  type?: string;
  /** Handles in the order first mentioned. Unknown but valid handles are included. */
  people: string[];
  tags: string[];
  /** Raw date text of the first `^when`. */
  when?: string;
  /** Raw date text of the first `due:when`. */
  due?: string;
}

/** A token starts the text or follows a space or opening punctuation, so `a@b.com` is not one. */
const BEFORE = /[\s([{"'«“‘،,;]/u;
/**
 * A token also ends as a whole word: not run into letters or another sigil. Otherwise cutting
 * `#atlas` out of `#atlas@b` would turn `@b` into a mention that was never typed as one.
 */
const GLUED = /[\p{L}\p{N}\p{M}_#!@+^]/u;
/** Name characters after `#`, `!` and `@`: letters and digits in any script, `-` and `_`. */
const NAME = /[\p{L}\p{N}\p{M}_-]+/uy;
/** `+tag`: ASCII only, as tags are `[a-z0-9-]` in the vault. */
const TAG = /[A-Za-z0-9-]+/y;
/** Date text after `^` or `due:`: up to the next space. M0.6b reads further where it can. */
const DATE_TEXT = /\S+/y;
const DUE = /due:/iy;
const HANDLE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** Punctuation that ends a sentence rather than a date: `due:thu.` is due Thursday. */
const TRAILING = /[.,;:!?،؛)\]}"'»”’]+$/u;

/** Folds a name for matching: Arabic spelling and case, and spaces, `_` and `-` alike. */
export function nameKey(name: string): string {
  return foldForSearch(name)
    .replace(/[\s_-]+/gu, "-")
    .replace(/^-+|-+$/g, "");
}

type Lookup = Map<string, string | null>;

/** Adds `key → value`; a key claimed by two different values maps to null (ambiguous). */
function claim(map: Lookup, name: string, value: string): void {
  const key = nameKey(name);
  if (key === "") return;
  const had = map.get(key);
  if (had === undefined) map.set(key, value);
  else if (had !== value) map.set(key, null);
}

/** Prebuilt name tables; tokenizing then costs one map lookup per token. */
export function createTokenizer(context: TokenContext): (text: string) => TokenResult {
  const projects: Lookup = new Map();
  // Slugs first and alone: a slug always wins over another project's alias.
  for (const p of context.projects) projects.set(nameKey(p.slug), p.slug);
  const projectNames: Lookup = new Map();
  for (const p of context.projects) {
    claim(projectNames, p.name, p.slug);
    for (const alias of p.aliases ?? []) claim(projectNames, alias, p.slug);
  }
  for (const [key, slug] of projectNames) if (!projects.has(key)) projects.set(key, slug);

  const types: Lookup = new Map();
  for (const key of SYSTEM_TYPES) types.set(key, key);
  for (const t of context.types) types.set(nameKey(t.key), t.key);
  for (const t of context.types) {
    for (const name of [t.letter, t.label, t.label_ar]) {
      if (!types.has(nameKey(name))) claim(types, name, t.key);
    }
  }

  const people: Lookup = new Map();
  for (const p of context.people) people.set(p.handle, p.handle);
  for (const p of context.people) {
    for (const alias of p.aliases ?? []) {
      if (!people.has(nameKey(alias))) claim(people, alias, p.handle);
    }
  }

  const resolvePerson = (name: string): string | undefined => {
    const found = people.get(nameKey(name));
    if (found !== undefined) return found ?? undefined;
    const handle = name.toLowerCase();
    return HANDLE.test(handle) ? handle : undefined; // a new person, added on save
  };

  return (text) => tokenize(text, { projects, types, resolvePerson });
}

interface Resolvers {
  projects: Lookup;
  types: Lookup;
  resolvePerson: (name: string) => string | undefined;
}

function match(re: RegExp, text: string, at: number): string | undefined {
  re.lastIndex = at;
  return re.exec(text)?.[0];
}

/** Reads the token starting at `i`, or returns undefined if there is none. */
function readToken(text: string, i: number, r: Resolvers): Omit<Token, "used"> | undefined {
  const sigil = text[i];
  if (sigil === "#" || sigil === "!" || sigil === "@") {
    const name = match(NAME, text, i + 1)?.replace(/[-_]+$/, "");
    if (!name) return undefined;
    const end = i + 1 + name.length;
    if (GLUED.test(text[end] ?? "")) return undefined;
    const base = { raw: text.slice(i, end), start: i, end };
    if (sigil === "@") {
      const value = r.resolvePerson(name);
      // `@` followed by something that is neither a person nor a handle is just text.
      return value === undefined ? undefined : { kind: "person", ...base, value };
    }
    const kind = sigil === "#" ? "project" : "type";
    const value = (sigil === "#" ? r.projects : r.types).get(nameKey(name)) ?? undefined;
    return value === undefined ? { kind, ...base } : { kind, ...base, value };
  }
  if (sigil === "+") {
    const tag = match(TAG, text, i + 1)?.replace(/-+$/, "");
    // Needs a Latin letter: `+965` and `+خطة` are text.
    if (!tag || !/[A-Za-z]/.test(tag)) return undefined;
    const end = i + 1 + tag.length;
    if (GLUED.test(text[end] ?? "")) return undefined;
    return { kind: "tag", raw: text.slice(i, end), start: i, end, value: tag.toLowerCase() };
  }
  const isDue = sigil === "d" || sigil === "D" ? match(DUE, text, i) !== undefined : false;
  if (sigil === "^" || isDue) {
    const from = i + (isDue ? 4 : 1);
    const date = match(DATE_TEXT, text, from)?.replace(TRAILING, "");
    if (!date) return undefined;
    const end = from + date.length;
    return { kind: isDue ? "due" : "when", raw: text.slice(i, end), start: i, end, value: date };
  }
  return undefined;
}

function tokenize(text: string, r: Resolvers): TokenResult {
  const tokens: Token[] = [];
  const result: TokenResult = { tokens, text, people: [], tags: [] };
  for (let i = 0; i < text.length; i++) {
    if (i > 0 && !BEFORE.test(text[i - 1] ?? "")) continue;
    const found = readToken(text, i, r);
    if (found === undefined) continue;
    const token: Token = { ...found, used: false };
    tokens.push(token);
    i = token.end - 1;
    const v = token.value;
    if (v === undefined) continue;
    switch (token.kind) {
      case "project":
      case "type":
      case "when":
      case "due":
        if (result[token.kind] === undefined) {
          result[token.kind] = v;
          token.used = true;
        }
        break;
      case "person":
        if (!result.people.includes(v)) result.people.push(v);
        token.used = true;
        break;
      case "tag":
        if (!result.tags.includes(v)) result.tags.push(v);
        token.used = true;
        break;
    }
  }
  result.text = removeUsed(text, tokens);
  return result;
}

/**
 * Cuts the used tokens out, except `@mentions`, which stay in the text (SPEC). Each cut also
 * takes the spaces after it, or, before the end of a line or closing punctuation, the spaces
 * before it, so no double space or "word ." is left.
 */
function removeUsed(text: string, tokens: readonly Token[]): string {
  let out = "";
  let from = 0;
  for (const t of tokens) {
    if (!t.used || t.kind === "person") continue;
    let start = t.start;
    let end = t.end;
    while (text[end] === " " || text[end] === "\t") end++;
    if (end === text.length || /[\r\n.,;:!?،؛)\]}»”’]/u.test(text[end] ?? "")) {
      end = t.end;
      while (start > from && (text[start - 1] === " " || text[start - 1] === "\t")) start--;
    }
    out += text.slice(from, start);
    from = end;
  }
  return (out + text.slice(from)).trim();
}
