// Matching typed filters against names: `p`'s project list and the `g p` picker.

/** Letters folded for matching: case and marks (accents, Arabic diacritics) ignored. */
export function fold(text: string): string {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}
