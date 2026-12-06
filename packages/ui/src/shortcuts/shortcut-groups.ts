// Shared by the cheat sheet and docs/SHORTCUTS.md: the registry's actions grouped by where
// they work, and each action's name in a language's strings.
import type { ShortcutId, ShortcutWhere } from "@ngz/contracts";
import type { Messages } from "../i18n/en.js";

/** The order of the groups on the cheat sheet and in docs/SHORTCUTS.md. */
export const WHERE_ORDER: readonly ShortcutWhere[] = [
  "app",
  "input",
  "list",
  "project",
  "timeline",
  "problems",
  "review",
  "setup",
  "global",
];

/** Items grouped by where they work, in WHERE_ORDER, keeping their order; empty groups left out. */
export function groupByWhere<T extends { readonly where: ShortcutWhere }>(
  items: readonly T[],
): Array<{ where: ShortcutWhere; items: T[] }> {
  return WHERE_ORDER.map((where) => ({
    where,
    items: items.filter((i) => i.where === where),
  })).filter((g) => g.items.length > 0);
}

/** An action's name in `messages`, or undefined when the strings have none. */
export function actionName(messages: Messages, id: ShortcutId): string | undefined {
  let node: unknown = messages.shortcuts.actions;
  for (const part of id.split(".")) {
    if (typeof node !== "object" || node === null) return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === "string" ? node : undefined;
}
