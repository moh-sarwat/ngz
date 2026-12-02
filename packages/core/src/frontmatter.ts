// Splits a Markdown file into its YAML frontmatter and body (docs/VAULT_FORMAT.md §2).

/** A Markdown file's two parts, with line endings normalised to LF. */
export interface SplitMarkdown {
  /** The YAML between the two `---` lines, without them. */
  yaml: string;
  /** Everything after the closing `---` line. */
  body: string;
}

/**
 * Removes a UTF-8 byte-order mark and turns CRLF line endings into LF. NGZ accepts both on
 * read and writes neither (§2).
 */
export function normaliseText(text: string): string {
  return (text.startsWith("﻿") ? text.slice(1) : text).replaceAll("\r\n", "\n");
}

/** A `---` delimiter line; trailing spaces are tolerated because editors leave them. */
function isDelimiter(line: string | undefined): boolean {
  return line !== undefined && line.trimEnd() === "---";
}

/**
 * Finds the frontmatter block: the file's first line is `---` and a later line is `---`.
 * Returns null when there is no such block; the caller reports that as a Problem.
 */
export function splitFrontmatter(text: string): SplitMarkdown | null {
  const lines = normaliseText(text).split("\n");
  if (!isDelimiter(lines[0])) return null;
  const close = lines.findIndex((line, i) => i > 0 && isDelimiter(line));
  if (close === -1) return null;
  return {
    yaml: lines.slice(1, close).join("\n"),
    body: lines.slice(close + 1).join("\n"),
  };
}
