// Writes docs/SHORTCUTS.md from the shortcut registry and the English UI strings, so the doc,
// the `?` cheat sheet and the app always agree. shortcuts-markdown.test.ts checks the file
// against this output; `pnpm test -u` rewrites it.
import { SHORTCUT_ACTIONS } from "@ngz/contracts";
import type { Messages } from "../i18n/en.js";
import { actionName, groupByWhere } from "./shortcut-groups.js";

export function shortcutsMarkdown(messages: Messages): string {
  const lines = [
    "# Keyboard shortcuts",
    "",
    "<!-- Generated from packages/contracts/src/shortcuts.ts and the English UI strings.",
    "     Do not edit by hand: run `pnpm test -u` to update it. -->",
    "",
    "Every action in NGZ has a key. Press `?` in the app to see this list, in English or Arabic,",
    "with any keys you changed.",
    "",
    "- Keys are written as on an English keyboard and bound to the key's position, so they",
    "  work the same with an Arabic layout active.",
    "- `Mod` is Ctrl on Windows and Linux, and Cmd on macOS.",
    "- Two keys with a space between them (`G P`) are pressed one after the other, within 800 ms.",
    "- Keys for lists and screens work while you are not typing. Press `Esc` to leave the input.",
    "- While you type in a text box, `Mod+Z` undoes your typing there; elsewhere it undoes",
    "  NGZ's last action.",
    "",
    "To change a key, put the action's id under `shortcuts:` in your vault's `ngz.yaml`",
    "(see [VAULT_FORMAT.md](VAULT_FORMAT.md)):",
    "",
    "```yaml",
    "shortcuts:",
    '  capture.quick: "Ctrl+Alt+Space"',
    "```",
  ];
  for (const group of groupByWhere(SHORTCUT_ACTIONS)) {
    lines.push("", `## ${messages.shortcuts.where[group.where]}`, "");
    lines.push("| Action | Keys | Id |", "| --- | --- | --- |");
    for (const action of group.items) {
      const name = actionName(messages, action.id) ?? action.id;
      lines.push(`| ${cell(name)} | \`${cell(action.keys)}\` | \`${action.id}\` |`);
    }
  }
  return `${lines.join("\n")}\n`;
}

/** Keeps a table cell's `|` from ending the cell. */
function cell(text: string): string {
  return text.replaceAll("|", "\\|");
}
