// What the `Ctrl/Cmd+K` palette lists (ADR-0028 §4 and addendum): commands, then projects,
// then, once something is typed, "Search entries for …". Kept apart from the box so the order
// and the filtering can be tested on their own.
import type { ProjectListItem, ShortcutId } from "@ngz/contracts";
import { filterProjects } from "../project/project-picker.js";
import { fold } from "../text-fold.js";

/**
 * The actions the palette can run, in cheat-sheet order: those that work anywhere and those of
 * the screen shown (ADR-0028 §15). Row actions (`x`, `t`, `p`, `d`, `Del`, `o`) are left out:
 * they act on the row the keys are on, which the palette hides. Each is listed only while
 * something shown handles it, so the project screen's appear only there.
 */
export const PALETTE_ACTIONS = [
  "go.capture",
  "go.project",
  "go.timeline",
  "search.open",
  "go.inbox",
  "go.problems",
  "input.focus",
  "project.setStatus",
  "project.rename",
  "timeline.when",
  "timeline.filter",
  "timeline.clearFilter",
  "undo",
  "backup.toggle",
  "language.switch",
  "help.shortcuts",
  "app.quit",
] as const satisfies readonly ShortcutId[];

/** A command the palette lists: an action, or "New project" (the picker's form, `g p` `Alt+Enter`). */
export type PaletteCommand = (typeof PALETTE_ACTIONS)[number] | "project.new";

export type PaletteRow =
  | { kind: "command"; id: PaletteCommand; label: string }
  | { kind: "project"; project: ProjectListItem }
  | { kind: "search"; text: string };

/** The commands offered now: the actions something shown handles, then "New project". */
export function paletteCommands(has: (id: ShortcutId) => boolean): PaletteCommand[] {
  return [...PALETTE_ACTIONS.filter(has), "project.new"];
}

/**
 * The rows for what is typed: commands whose label holds it, then projects whose name, slug
 * or alias does (as in `g p`), then a search for it. Case and marks are ignored throughout.
 * Projects keep the order they come in: newest activity first, archived ones last.
 */
export function paletteRows(
  commands: readonly { id: PaletteCommand; label: string }[],
  projects: readonly ProjectListItem[],
  typed: string,
): PaletteRow[] {
  const text = typed.trim();
  const f = fold(text);
  return [
    ...commands
      .filter((c) => f === "" || fold(c.label).includes(f))
      .map((c) => ({ kind: "command" as const, ...c })),
    ...filterProjects(projects, text).map((project) => ({ kind: "project" as const, project })),
    ...(text === "" ? [] : [{ kind: "search" as const, text }]),
  ];
}
