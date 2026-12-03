// Folds text for search (docs/SPEC.md "Arabic and right-to-left text", ADR-0008). The same
// folding runs on the text stored in the index and on the query, so spelling variants meet:
// "إدارة" finds "ادارة", "مُدِير" finds "مدير", "٢٠٢٦" finds "2026".

/** Arabic diacritics (harakat, tanween, shadda, sukun, superscript alef) and Quranic marks. */
const ARABIC_MARKS = /[ؐ-ًؚ-ٰٟۖ-ۜ۟-۪ۨ-ۭ]/g;
/** Tatweel, the stretching stroke: "مـــدير" is "مدير". */
const TATWEEL = /ـ/g;
/** أ إ آ ٱ → ا */
const ALEF_FORMS = /[آأإٱ]/g;
const TAA_MARBUTA = /ة/g;
const ALEF_MAQSURA = /ى/g;
/** Arabic-Indic (٠–٩) and Eastern Arabic-Indic (۰–۹) digits. */
const ARABIC_DIGITS = /[٠-٩۰-۹]/g;

/** Folds Arabic spelling variants and case. Latin accents are folded by the FTS tokenizer. */
export function foldForSearch(text: string): string {
  return text
    .normalize("NFC") // ا + hamza mark → أ, so the next steps see one form
    .replace(ARABIC_MARKS, "")
    .replace(TATWEEL, "")
    .replace(ALEF_FORMS, "ا")
    .replace(TAA_MARBUTA, "ه")
    .replace(ALEF_MAQSURA, "ي")
    .replace(ARABIC_DIGITS, (d) => String(d.charCodeAt(0) & 0x0f)) // U+0663 → 3
    .toLowerCase();
}

/** Words as the FTS tokenizer sees them: runs of letters, digits and combining marks. */
const WORD = /[\p{L}\p{N}\p{M}]+/gu;

/**
 * The Arabic article with an optional joined conjunction or preposition (ال، وال، فال، بال،
 * كال) or لل, followed by at least two letters, so "الدفع" also indexes as "دفع". Runs on
 * folded text.
 */
const ARTICLE = /^(?:[وفبك]?ال|لل)(?=[ء-ي]{2})/;

/** A folded word without the Arabic article: "والدفع" → "دفع". Other words are unchanged. */
export function stripArticle(foldedWord: string): string {
  return foldedWord.replace(ARTICLE, "");
}

/**
 * The text to store in the index for `text`: folded, plus each Arabic word that starts with
 * the article again without it. Searching "دفع" then finds "الدفع" and "والدفع" (ADR-0008).
 */
export function indexText(text: string): string {
  const folded = foldForSearch(text);
  const extra = new Set<string>();
  for (const word of folded.match(WORD) ?? []) {
    const bare = stripArticle(word);
    if (bare !== word) extra.add(bare);
  }
  return extra.size === 0 ? folded : `${folded}\n${[...extra].join(" ")}`;
}

/**
 * An FTS5 query for what the user typed: every word must match the start of a word in the
 * text. Each word is quoted, so FTS syntax in the input (`OR`, `NEAR(`, `*`, `"`) is plain
 * text. Null when the input has no words.
 */
export function ftsQuery(input: string): string | null {
  const words = foldForSearch(input).match(WORD);
  if (words === null) return null;
  return words.map((w) => `"${w}"*`).join(" ");
}
