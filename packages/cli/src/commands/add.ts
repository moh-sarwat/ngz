// `ngz add "<text>"`: save one line with captureEntry (tokens and rules, no AI), then update
// the index. This file only turns the result into text: the saving is shared with the app.
import type { CaptureHint, CaptureWarning } from "@ngz/contracts";
import { VaultIndex } from "@ngz/core";
import { type Captured, captureEntry, FALLBACK_TYPE, loadCaptureVault } from "@ngz/parser";
import { EXIT, type ExitCode, type Io, UsageError } from "../io.js";

export { FALLBACK_TYPE };

export async function add(args: string[], vault: string, io: Io): Promise<ExitCode> {
  const input = args.join(" ").trim();
  if (input === "") throw new UsageError(`ngz add needs the text to log`);

  const context = await loadCaptureVault(vault);
  for (const warning of context.warnings) io.err(`warning: ${warningText(warning)}`);
  const saved = await captureEntry(context, input, { source: "cli", now: io.now() });
  io.out(`Saved ${summary(saved)}`);
  io.out(`  ${saved.path}`);
  for (const hint of saved.hints) io.out(`  ${hintText(hint)}`);
  if (saved.peopleAdded.length > 0) {
    io.out(`Added ${saved.peopleAdded.map((h) => `@${h}`).join(", ")} to people.yaml`);
  }

  let ok = true;
  for (const warning of saved.warnings) {
    ok = false;
    io.err(`warning: ${warningText(warning)}`);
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
    const message = error instanceof Error ? error.message : String(error);
    io.err(`warning: ${warningText({ code: "INDEX_NOT_UPDATED", message })}`);
    io.err(`  run "ngz reindex" to rebuild it`);
  }
  return ok ? EXIT.ok : EXIT.failed;
}

/** `blocker in atlas · @sara · due 2026-12-10 · +legal`, or `note in the Inbox`. */
function summary({ entry, parse }: Captured): string {
  const parts = [
    `${entry.status === undefined ? entry.type : `${entry.type} ${entry.status}`} in ${entry.project ?? "the Inbox"}`,
    ...parse.people.map((h) => `@${h}`),
  ];
  if (parse.when !== undefined) parts.push(`on ${entry.occurred.slice(0, 16).replace("T", " ")}`);
  if (entry.due !== undefined) parts.push(`due ${entry.due}`);
  parts.push(...parse.tags.map((t) => `+${t}`));
  return parts.join(" · ");
}

function hintText(hint: CaptureHint): string {
  switch (hint.code) {
    case "PROJECT_NOT_MATCHED":
      return `${hint.raw} names no project, or more than one; it stays in the text`;
    case "TYPE_NOT_MATCHED":
      return `${hint.raw} names no type; it stays in the text`;
    case "STATUS_NOT_READ":
      return `${hint.raw} needs a status after it (on track, at risk, blocked, paused or done); it stays in the text`;
    case "RESOLUTION_TYPED":
      return `${hint.raw} stays in the text: resolve an open loop from the app with x`;
    case "DATE_UNREADABLE":
      return `${hint.raw} is not a date I can read; it stays in the text`;
    case "DUE_SECOND":
      return `${hint.raw} stays in the text: only the first due date counts`;
    case "DUE_NO_TYPE":
      return `${hint.raw} stays in the text: ${useDueTypes("no type given", hint.dueTypes)}`;
    case "DUE_NOT_ON_TYPE":
      return `${hint.raw} stays in the text: ${useDueTypes(`${hint.type} has no due date`, hint.dueTypes)}`;
    case "PROJECT_SUGGESTED":
      return `Did you mean #${hint.project}? Not applied.`;
    case "TYPE_DEFAULTED":
      return `No type given; saved as ${hint.type}. Add !x next time to choose one.`;
  }
}

/** e.g. `update has no due date, use !a (action) or !w (waiting)` (ADR-0016). */
function useDueTypes(lead: string, dueTypes: readonly { key: string; letter: string }[]): string {
  if (dueTypes.length === 0) return `${lead}, and no type in types.yaml has one`;
  return `${lead}, use ${dueTypes.map((t) => `!${t.letter} (${t.key})`).join(" or ")}`;
}

function warningText(warning: CaptureWarning): string {
  switch (warning.code) {
    case "PEOPLE_UNREADABLE":
      return `${warning.problem.path}: ${warning.problem.message}; @mentions are read as new people`;
    case "PEOPLE_NOT_SAVED":
      return `the entry is saved, but people.yaml was not updated: ${warning.message}`;
    case "INDEX_NOT_UPDATED":
      return `the entry is saved, but the index was not updated: ${warning.message}`;
  }
}
