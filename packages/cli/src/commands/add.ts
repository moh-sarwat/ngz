// `ngz add "<text>"`: parse one line with tokens and rules (no AI), save it as an entry, add
// new @people to people.yaml, then update the index. The entry is saved first; a failure
// after that is reported as a warning, never by losing the entry (hard rule 3).
import { type EntryFrontmatter, NgzError, type Problem, resolveVaultConfig } from "@ngz/contracts";
import {
  addPeople,
  createEntry,
  readPeople,
  readProjects,
  readTypes,
  readVaultConfig,
  VaultIndex,
} from "@ngz/core";
import { createParser, occurredTimestamp, type ParseResult } from "@ngz/parser";
import { ulid } from "ulid";
import { EXIT, type ExitCode, type Io, UsageError } from "../io.js";

/** The type saved when nothing typed or found gives one, with the AI off (ADR-0013). */
export const FALLBACK_TYPE = "note";

export async function add(args: string[], vault: string, io: Io): Promise<ExitCode> {
  const input = args.join(" ").trim();
  if (input === "") throw new UsageError(`ngz add needs the text to log`);
  const now = io.now();

  const [config, types, people, projects] = await Promise.all([
    readVaultConfig(vault),
    readTypes(vault),
    readPeople(vault),
    readProjects(vault),
  ]);
  // Without a usable ngz.yaml (e.g. a newer format) or types.yaml, nothing is written.
  if (!config.ok) throw cannotAdd(config.problem);
  if (!types.ok) throw cannotAdd(types.problem);
  if (!people.ok) io.err(`warning: ${describe(people.problem)}; @mentions are read as new people`);

  const parse = createParser({
    projects: projects.projects.map((p) => p.data),
    types: types.file.data,
    people: people.ok ? people.file.data : [],
    locale: resolveVaultConfig(config.file.data).locale,
  });
  const result = parse(input, now);

  const created = occurredTimestamp({ date: localDate(now) }, now);
  const type = result.type ?? FALLBACK_TYPE;
  const entry: EntryFrontmatter = {
    v: 1,
    id: ulid(now.getTime()),
    type,
    project: result.project,
    occurred: result.when === undefined ? created : occurredTimestamp(result.when, now),
    created,
    people: result.people,
    owner: result.owner,
    due: result.due,
    tags: result.tags,
    source: "cli",
    // Reviewed only when every field set was typed as a token, the type included.
    parse: { by: result.by, reviewed: result.by === "tokens" && result.type !== undefined },
  };
  const saved = await createEntry(vault, entry, `${result.text}\n`);
  io.out(`Saved ${summary(saved.data, result)}`);
  io.out(`  ${saved.path}`);
  const dueTypes = types.file.data
    .filter((t) => t.fields?.includes("due"))
    .map((t) => `!${t.letter} (${t.key})`);
  for (const line of notes(result, dueTypes)) io.out(line);

  let ok = true;
  const known = new Set(people.ok ? people.file.data.map((p) => p.handle) : []);
  const fresh = result.people.filter((h) => !known.has(h));
  if (fresh.length > 0) {
    try {
      const added = await addPeople(vault, fresh);
      if (added.length > 0) io.out(`Added ${added.map((h) => `@${h}`).join(", ")} to people.yaml`);
    } catch (error) {
      ok = false;
      io.err(`warning: the entry is saved, but people.yaml was not updated: ${message(error)}`);
    }
  }
  try {
    const index = VaultIndex.open(vault);
    try {
      if (index.fresh) await index.reindex();
      else await index.update([saved.path]);
    } finally {
      index.close();
    }
  } catch (error) {
    ok = false;
    io.err(`warning: the entry is saved, but the index was not updated: ${message(error)}`);
    io.err(`  run "ngz reindex" to rebuild it`);
  }
  return ok ? EXIT.ok : EXIT.failed;
}

/** `blocker in atlas · @sara · due 2026-12-10 · +legal`, or `note in the Inbox`. */
function summary(entry: EntryFrontmatter, result: ParseResult): string {
  const parts = [
    `${entry.type} in ${entry.project ?? "the Inbox"}`,
    ...result.people.map((h) => `@${h}`),
  ];
  if (result.when !== undefined) parts.push(`on ${entry.occurred.slice(0, 16).replace("T", " ")}`);
  if (entry.due !== undefined) parts.push(`due ${entry.due}`);
  parts.push(...result.tags.map((t) => `+${t}`));
  return parts.join(" · ");
}

/** What the user may want to fix: names not known, a near miss, a type left to the default. */
function notes(result: ParseResult, dueTypes: readonly string[]): string[] {
  const lines: string[] = [];
  for (const token of result.tokens) {
    if (token.used) continue;
    if (token.kind === "project" && token.value === undefined) {
      lines.push(`  ${token.raw} names no project, or more than one; it stays in the text`);
    } else if (token.kind === "type" && token.value === undefined) {
      lines.push(`  ${token.raw} names no type; it stays in the text`);
    } else if ((token.kind === "when" || token.kind === "due") && token.date === undefined) {
      lines.push(`  ${token.raw} is not a date I can read; it stays in the text`);
    } else if (token.kind === "due") {
      lines.push(`  ${token.raw} stays in the text: ${dueReason(result, dueTypes)}`);
    }
  }
  if (result.suggestion !== undefined) {
    lines.push(`  Did you mean #${result.suggestion}? Not applied.`);
  }
  if (result.type === undefined) {
    lines.push(`  No type given; saved as ${FALLBACK_TYPE}. Add !x next time to choose one.`);
  }
  return lines;
}

/**
 * Why a readable `due:` was not used: a second one, or a type without a due date (ADR-0016),
 * e.g. `update has no due date, use !a (action) or !w (waiting)`.
 */
function dueReason(result: ParseResult, dueTypes: readonly string[]): string {
  if (result.due !== undefined) return "only the first due date counts";
  const lead = result.type === undefined ? "no type given" : `${result.type} has no due date`;
  if (dueTypes.length === 0) return `${lead}, and no type in types.yaml has one`;
  return `${lead}, use ${dueTypes.join(" or ")}`;
}

function cannotAdd(problem: Problem): NgzError {
  return new NgzError("VAULT_FILE_INVALID", `${describe(problem)}; nothing was saved`);
}

function describe(problem: Problem): string {
  return `${problem.path}: ${problem.message}`;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function localDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
