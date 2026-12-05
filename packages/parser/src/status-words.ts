// The status a `!status` line sets, read from its first words (ADR-0023 addendum, M1.7c):
// "!status at risk vendor late" is at-risk. English or Arabic, with a hyphen or a space,
// ignoring case and Arabic marks. The words stay in the text, which is the status's note.
import type { ProjectStatus } from "@ngz/contracts";
import { foldForSearch } from "@ngz/core";

/** Phrases for each status, folded the same way as the text before comparing. */
const PHRASES: ReadonlyArray<readonly [ProjectStatus, string]> = [
  ["on-track", "on track"],
  ["on-track", "ontrack"],
  ["on-track", "على المسار"],
  ["at-risk", "at risk"],
  ["at-risk", "معرض للخطر"],
  ["at-risk", "في خطر"],
  ["blocked", "blocked"],
  ["blocked", "متوقف"],
  ["paused", "paused"],
  ["paused", "on hold"],
  ["paused", "معلق"],
  ["done", "done"],
  ["done", "منجز"],
  ["done", "مكتمل"],
];

/** A word as compared: folded, hyphens as spaces, punctuation at its ends dropped. */
function wordsOf(text: string): string[] {
  return foldForSearch(text)
    .replace(/-/g, " ")
    .split(/\s+/u)
    .map((w) => w.replace(/^[\p{P}]+|[\p{P}]+$/gu, ""))
    .filter((w) => w !== "");
}

/** The status the text starts with, or undefined when its first words name none. */
export function readStatus(text: string): ProjectStatus | undefined {
  const words = wordsOf(text);
  for (const [status, phrase] of PHRASES) {
    const want = wordsOf(phrase);
    if (want.every((w, i) => words[i] === w)) return status;
  }
  return undefined;
}
