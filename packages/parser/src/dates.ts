// Dates (docs/SPEC.md "Capture & parsing", ADR-0010 §4–5, ADR-0011): reads the date after `^`
// and `due:`. NGZ's own rules read weekdays, numeric dates in the vault's `date_order`,
// Eastern Arabic numerals, `-2d`, week words and Arabic day words; other English phrases
// ("2 days ago", "dec 5", "tomorrow morning") go to chrono-node. `^` reads back in time,
// `due:` ahead. Results are wall-clock dates in the user's local time.
import type { DateOrder, WeekStart } from "@ngz/contracts";
import { foldForSearch } from "@ngz/core";
import * as chrono from "chrono-node";

export interface DateLocale {
  date_order: DateOrder;
  week_start: WeekStart;
}

export const DEFAULT_DATE_LOCALE: DateLocale = { date_order: "DMY", week_start: "sunday" };

/** `^` reads back in time (things logged have happened); `due:` reads ahead (ADR-0010 §5). */
export type DateDirection = "past" | "future";

/** A local wall-clock date, `YYYY-MM-DD`, with `HH:MM` when a time was said. */
export interface LocalDate {
  date: string;
  time?: string;
}

export interface DateReading {
  value: LocalDate;
  /** Where the date words end in the text (exclusive), trailing punctuation left out. */
  end: number;
}

/** Days since 1970-01-01; calendar arithmetic in whole days, free of DST. */
type Day = number;

const MS_PER_DAY = 86_400_000;
const dayOf = (y: number, m: number, d: number): Day => Date.UTC(y, m - 1, d) / MS_PER_DAY;
const partsOf = (day: Day) => {
  const t = new Date(day * MS_PER_DAY);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
};
/** 0 = Sunday, as `Date.getDay()`. 1970-01-01 was a Thursday. */
const weekdayOf = (day: Day): number => (((day + 4) % 7) + 7) % 7;
const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** The day for y-m-d, or undefined if there is no such date (31/11, 29/2 in 2027). */
function validDay(y: number, m: number, d: number): Day | undefined {
  if (y < 1000 || y > 9999 || m < 1 || m > 12 || d < 1 || d > 31) return undefined;
  const day = dayOf(y, m, d);
  const back = partsOf(day);
  return back.m === m && back.d === d ? day : undefined;
}

function isoDate(day: Day): string {
  const { y, m, d } = partsOf(day);
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
}

interface Clock {
  today: Day;
  minutes: number;
  direction: DateDirection;
  locale: DateLocale;
}

interface Found {
  day: Day;
  minutes?: number;
}

const WEEKDAYS: Record<string, number> = {};
for (const [i, names] of [
  "sun sunday الاحد احد",
  "mon monday الاثنين اثنين الاتنين اتنين",
  "tue tues tuesday الثلاثاء ثلاثاء الثلاثا ثلاثا",
  "wed weds wednesday الاربعاء اربعاء الاربعا اربعا",
  "thu thur thurs thursday الخميس خميس",
  "fri friday الجمعه جمعه",
  "sat saturday السبت سبت",
].entries()) {
  for (const name of names.split(" ")) WEEKDAYS[name] = i;
}
const WEEK_START_INDEX: Record<WeekStart, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

/** Day words, folded (ADR-0008), as offsets from today. Includes Gulf spoken forms. */
const DAY_WORDS: Record<string, number> = {
  today: 0,
  yesterday: -1,
  tomorrow: 1,
  اليوم: 0,
  امس: -1,
  البارحه: -1,
  مبارح: -1,
  امبارح: -1,
  "اول امس": -2,
  "قبل امس": -2,
  "اول البارحه": -2,
  "اول مبارح": -2,
  غدا: 1,
  بكره: 1,
  بكرا: 1,
  باكر: 1,
  باجر: 1,
  "بعد غد": 2,
  "بعد بكره": 2,
  "بعد بكرا": 2,
  "بعد باجر": 2,
};

/** "next" and "last" after a weekday or الاسبوع, folded. */
const NEXT = /^(?:next|القادم|المقبل|الجاي|الياي)$/;
const LAST = /^(?:last|الماضي|السابق|اللي فات)$/;
const NEXT_WEEK = /^(?:next week|الاسبوع (?:القادم|المقبل|الجاي|الياي))$/;
const LAST_WEEK = /^(?:last week|الاسبوع (?:الماضي|السابق|اللي فات))$/;
const THIS_WEEK = /^(?:this week|هذا الاسبوع|الاسبوع هذا|هالاسبوع)$/;

/** `-2d`, `+3d`, `-1w`. */
const SHORTHAND = /^([+-])(\d{1,3})([dw])$/;
/** "قبل يومين", "بعد 3 ايام", "قبل اسبوع". */
const AR_RELATIVE = /^(قبل|بعد) (?:(\d{1,3}) )?(يوم|يومين|ايام|اسبوع|اسبوعين|اسابيع)$/;
const NUMERIC = /^(\d{1,4})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/;
const NUMERIC_START = /^\d+[/.-]\d/;
const ARABIC_LETTER = /[؀-ۿ]/;
/** A time: `3pm`, `3:30 pm`, `15:00`, `at 3pm`, `الساعه 3 مساء`, `3م`. Folded text. */
const TIME =
  /^(?:at |الساعه )?(\d{1,2})(?::(\d{2}))? ?(am|pm|a\.m\.|p\.m\.|صباحا|صباح|ص|مساءا|مساء|م)?$/;
const PM = new Set(["pm", "p.m.", "مساءا", "مساء", "م"]);

/** Minutes after midnight, or undefined. A bare number is not a time: `^tue 5` is Tuesday. */
function parseTime(text: string): number | undefined {
  if (text === "noon") return 12 * 60;
  if (text === "midnight") return 0;
  const m = TIME.exec(text);
  if (m === null) return undefined;
  const [, h, min, suffix] = m;
  let hour = Number(h);
  const minute = min === undefined ? 0 : Number(min);
  if (minute > 59) return undefined;
  if (suffix !== undefined) {
    if (hour < 1 || hour > 12) return undefined;
    hour = (hour % 12) + (PM.has(suffix) ? 12 : 0);
  } else if (min === undefined || hour > 23) {
    return undefined;
  }
  return hour * 60 + minute;
}

/** The weekday `wd` as a lone word, `next`/`last` before it, or القادم/الماضي after it. */
function weekdayDay(words: readonly string[], c: Clock): Day | undefined {
  const rest = words[0] === "يوم" ? words.slice(1) : words;
  let name = rest[0];
  let which = rest.slice(1).join(" ");
  if (rest.length === 2 && (name === "next" || name === "last" || name === "this")) {
    which = name;
    name = rest[1];
  }
  const wd = name === undefined ? undefined : WEEKDAYS[name];
  if (wd === undefined) return undefined;
  const ahead = (wd - weekdayOf(c.today) + 7) % 7; // 0 when today is that weekday
  const back = (weekdayOf(c.today) - wd + 7) % 7;
  if (NEXT.test(which)) return c.today + (ahead || 7);
  if (LAST.test(which)) return c.today - (back || 7);
  if (which !== "" && which !== "this") return undefined;
  // ADR-0010 §5: `^tue` is the most recent Tuesday, `due:thu` the next Thursday; today counts.
  return c.direction === "past" ? c.today - back : c.today + ahead;
}

/** "last week", "next week", "this week", الاسبوع الماضي… (ADR-0011 §2). */
function weekDay(phrase: string, c: Clock): Day | undefined {
  const offset = LAST_WEEK.test(phrase)
    ? -1
    : NEXT_WEEK.test(phrase)
      ? 1
      : THIS_WEEK.test(phrase)
        ? 0
        : undefined;
  if (offset === undefined) return undefined;
  if (c.direction === "past") return c.today + 7 * offset;
  // `due:` a week means by its last day, the day before the next `week_start`.
  const start = c.today - ((weekdayOf(c.today) - WEEK_START_INDEX[c.locale.week_start] + 7) % 7);
  return start + 6 + 7 * offset;
}

/** 28/11, 11/28, 28/11/26, 2026-11-28, read in `date_order`; a missing year by direction. */
function numericDay(phrase: string, c: Clock): Day | undefined {
  const m = NUMERIC.exec(phrase);
  if (m === null) return undefined;
  const [a = "", b = "", third] = m.slice(1);
  let y: number | undefined;
  let mo: number;
  let d: number;
  const year = (s: string) => (s.length === 2 ? 2000 + Number(s) : Number(s));
  if (a.length === 4) {
    if (third === undefined) return undefined;
    [y, mo, d] = [Number(a), Number(b), Number(third)];
  } else if (a.length > 2) {
    return undefined;
  } else if (third !== undefined) {
    const order = c.locale.date_order;
    if (order === "DMY") [d, mo, y] = [Number(a), Number(b), year(third)];
    else if (order === "MDY") [mo, d, y] = [Number(a), Number(b), year(third)];
    else if (third.length === 2) [y, mo, d] = [year(a), Number(b), Number(third)];
    else return undefined;
  } else if (c.locale.date_order === "DMY") {
    [d, mo] = [Number(a), Number(b)];
  } else {
    [mo, d] = [Number(a), Number(b)];
  }
  if (y !== undefined) return validDay(y, mo, d);
  return nearestYear(mo, d, c);
}

/** Month and day without a year: the most recent for `^`, the next for `due:`; today counts. */
function nearestYear(mo: number, d: number, c: Clock): Day | undefined {
  const { y } = partsOf(c.today);
  const thisYear = validDay(y, mo, d);
  if (c.direction === "past") {
    return thisYear !== undefined && thisYear <= c.today ? thisYear : validDay(y - 1, mo, d);
  }
  return thisYear !== undefined && thisYear >= c.today ? thisYear : validDay(y + 1, mo, d);
}

function relativeDay(phrase: string, c: Clock): Day | undefined {
  const short = SHORTHAND.exec(phrase);
  if (short !== null) {
    const n = Number(short[2]) * (short[3] === "w" ? 7 : 1);
    return c.today + (short[1] === "-" ? -n : n);
  }
  const ar = AR_RELATIVE.exec(phrase);
  if (ar === null) return undefined;
  const [, dir, count, unit = ""] = ar;
  const dual = unit === "يومين" || unit === "اسبوعين";
  if (dual && count !== undefined) return undefined; // "قبل 3 يومين" is not a date
  const n = dual ? 2 : count === undefined ? 1 : Number(count);
  if ((unit === "ايام" || unit === "اسابيع") && count === undefined) return undefined;
  const days = n * (unit.startsWith("اسبوع") || unit === "اسابيع" ? 7 : 1);
  return c.today + (dir === "قبل" ? -days : days);
}

/** A date head with nothing after it. */
function headDay(words: readonly string[], c: Clock): Day | undefined {
  const phrase = words.join(" ");
  const word = DAY_WORDS[phrase];
  if (word !== undefined) return c.today + word;
  return (
    weekdayDay(words, c) ?? weekDay(phrase, c) ?? numericDay(phrase, c) ?? relativeDay(phrase, c)
  );
}

/** NGZ's own rules: a date head, optionally followed by a time; or a time alone. */
function ownRules(words: readonly string[], c: Clock): Found | undefined {
  for (let split = words.length; split >= 1; split--) {
    const day = headDay(words.slice(0, split), c);
    if (day === undefined) continue;
    if (split === words.length) return { day };
    const minutes = parseTime(words.slice(split).join(" "));
    if (minutes !== undefined) return { day, minutes };
  }
  const minutes = parseTime(words.join(" "));
  if (minutes === undefined) return undefined;
  // A time alone is today's, or the last one already past (`^`) or the next one ahead (`due:`).
  if (c.direction === "past") return { day: minutes > c.minutes ? c.today - 1 : c.today, minutes };
  return { day: minutes < c.minutes ? c.today + 1 : c.today, minutes };
}

/** chrono-node for English phrases NGZ has no rule for; it must read the whole phrase. */
/**
 * chrono-node for English phrases NGZ has no rule for. One call reads the longest date at the
 * start of `text`; `length` is how much of it that date covers.
 */
function chronoRules(
  text: string,
  now: Date,
  c: Clock,
): { found: Found; length: number } | undefined {
  const r = chrono.casual.parse(
    text,
    { instant: now },
    { forwardDate: c.direction === "future" },
  )[0];
  if (r === undefined || r.index !== 0) return undefined;
  const s = r.start;
  const at = s.date();
  let day = validDay(at.getFullYear(), at.getMonth() + 1, at.getDate());
  if (day === undefined) return undefined;
  // `^dec 5` on 3 December is last year's: things logged have happened.
  if (c.direction === "past" && day > c.today && s.isCertain("month") && !s.isCertain("year")) {
    const { y, m, d } = partsOf(day);
    day = validDay(y - 1, m, d);
    if (day === undefined) return undefined;
  }
  const found = s.isCertain("hour")
    ? { day, minutes: at.getHours() * 60 + at.getMinutes() }
    : { day };
  return { found, length: r.text.length };
}

/** Eastern Arabic and Persian digits to ASCII, keeping every position in the string. */
const asciiDigits = (s: string) => s.replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 0x0f));

/** Sentence punctuation after a date word ends the date: `due:thu.` is due Thursday. */
const TRAILING = /[.,;:!?،؛)\]}"'»”’]+$/u;
/** A word that starts another token ends the date. */
const TOKEN_START = /^(?:[#!@+^]|due:)/i;
/** The longest date NGZ reads: "اول امس الساعه 3 مساء", "next tue at 3 pm". */
const MAX_WORDS = 6;

interface Word {
  start: number;
  end: number;
  text: string;
}

/** The words a date at `from` may span: same line, not into another token or past a full stop. */
function dateWords(text: string, from: number): Word[] {
  const words: Word[] = [];
  const re = /[^\s]+/y;
  let at = from;
  while (words.length < MAX_WORDS) {
    re.lastIndex = at;
    const raw = re.exec(text)?.[0];
    if (raw === undefined) break;
    if (words.length > 0 && TOKEN_START.test(raw)) break;
    const word = raw.replace(TRAILING, "");
    if (word === "") break;
    words.push({ start: at, end: at + word.length, text: word });
    if (word !== raw) break;
    at += raw.length;
    while (text[at] === " " || text[at] === "\t") at++;
  }
  return words;
}

function clockOf(now: Date, direction: DateDirection, locale: DateLocale): Clock {
  return {
    today: dayOf(now.getFullYear(), now.getMonth() + 1, now.getDate()),
    minutes: now.getHours() * 60 + now.getMinutes(),
    direction,
    locale,
  };
}

function toLocalDate(found: Found): LocalDate {
  const date = isoDate(found.day);
  if (found.minutes === undefined) return { date };
  return { date, time: `${pad(Math.floor(found.minutes / 60))}:${pad(found.minutes % 60)}` };
}

/**
 * Reads a date starting at `from`, taking words while they still read as one (ADR-0010 §4):
 * in `^yesterday 3pm met Sara` the date is "yesterday 3pm". A `due:` date carries no time,
 * so `due:thu 5pm` reads "thu" and leaves "5pm" in the text. Undefined if no date starts there.
 */
export function readDate(
  text: string,
  from: number,
  direction: DateDirection,
  now: Date = new Date(),
  locale: DateLocale = DEFAULT_DATE_LOCALE,
): DateReading | undefined {
  const words = dateWords(text, from);
  const first = words[0];
  if (first === undefined) return undefined;
  const c = clockOf(now, direction, locale);
  const folded = words.map((w) => foldForSearch(w.text));
  // Weekdays and numeric dates are NGZ's alone: chrono would read `^fri` ahead and 11/28 MDY.
  // Arabic is too: chrono reads only English.
  const second = folded[1];
  const ownOnly =
    ARABIC_LETTER.test(folded[0] ?? "") ||
    NUMERIC_START.test(folded[0] ?? "") ||
    WEEKDAYS[folded[0] ?? ""] !== undefined ||
    (second !== undefined && WEEKDAYS[second] !== undefined);
  // A due date is a day, so a reading with a time is skipped for a shorter one.
  const fits = (found: Found | undefined): found is Found =>
    found !== undefined && (direction === "past" || found.minutes === undefined);

  // NGZ's rules: the most words that still read as a date.
  let best: { found: Found; words: number } | undefined;
  for (let k = words.length; k >= 1 && best === undefined; k--) {
    const found = ownRules(folded.slice(0, k), c);
    if (fits(found)) best = { found, words: k };
  }
  // chrono-node, once per shorter span: it reads the longest date it can by itself. Its date
  // must end at the end of a word, and wins only when it reads more words than NGZ's rules.
  for (let k = words.length; !ownOnly && k > (best?.words ?? 0); ) {
    const span = asciiDigits(text.slice(first.start, (words[k - 1] as Word).end));
    const read = chronoRules(span, now, c);
    if (read === undefined) break;
    const n = words.findIndex((w) => w.end === first.start + read.length) + 1;
    if (n === 0) break;
    if (fits(read.found)) {
      if (n > (best?.words ?? 0)) best = { found: read.found, words: n };
      break;
    }
    k = n - 1;
  }
  if (best === undefined) return undefined;
  return { value: toLocalDate(best.found), end: (words[best.words - 1] as Word).end };
}

/** Reads `phrase` as one whole date, or undefined if any of it is not part of the date. */
export function parseDate(
  phrase: string,
  direction: DateDirection,
  now: Date = new Date(),
  locale: DateLocale = DEFAULT_DATE_LOCALE,
): LocalDate | undefined {
  const text = phrase.trim();
  const r = readDate(text, 0, direction, now, locale);
  return r !== undefined && r.end === text.length ? r.value : undefined;
}

/**
 * The `occurred` timestamp for a date read from `^`: ISO 8601 with the local UTC offset. With
 * no time said, the time it was typed is used (ADR-0011 §1), so a day's entries keep their order.
 */
export function occurredTimestamp(value: LocalDate, now: Date = new Date()): string {
  const [y = 0, m = 1, d = 1] = value.date.split("-").map(Number);
  const local = new Date(y, m - 1, d, now.getHours(), now.getMinutes(), now.getSeconds());
  if (value.time !== undefined) {
    const [h = 0, min = 0] = value.time.split(":").map(Number);
    local.setHours(h, min, 0);
  }
  const offset = -local.getTimezoneOffset();
  const sign = offset < 0 ? "-" : "+";
  const abs = Math.abs(offset);
  return (
    `${pad(local.getFullYear(), 4)}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}` +
    `T${pad(local.getHours())}:${pad(local.getMinutes())}:${pad(local.getSeconds())}` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  );
}
