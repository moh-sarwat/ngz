import { SHORTCUT_ACTIONS } from "@ngz/contracts";
import { describe, expect, it } from "vitest";
import { ar } from "../i18n/ar.js";
import { en } from "../i18n/en.js";
import { actionName } from "./shortcut-groups.js";
import { shortcutsMarkdown } from "./shortcuts-markdown.js";

describe("shortcut names", () => {
  it.each([
    ["en", en],
    ["ar", ar],
  ] as const)("names every action in %s", (_, messages) => {
    const missing = SHORTCUT_ACTIONS.filter((a) => actionName(messages, a.id) === undefined);
    expect(missing.map((a) => a.id)).toEqual([]);
  });
});

describe("docs/SHORTCUTS.md", () => {
  it("lists every action", () => {
    const md = shortcutsMarkdown(en);
    for (const action of SHORTCUT_ACTIONS) expect(md).toContain(`\`${action.id}\``);
  });

  // If this fails, the registry or its English names changed: run `pnpm test -u` and commit
  // the new docs/SHORTCUTS.md.
  it("is up to date", async () => {
    await expect(shortcutsMarkdown(en)).toMatchFileSnapshot("../../../../docs/SHORTCUTS.md");
  });
});
