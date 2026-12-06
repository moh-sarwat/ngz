import type { ProjectListItem, ShortcutId } from "@ngz/contracts";
import { describe, expect, it } from "vitest";
import { PALETTE_ACTIONS, paletteCommands, paletteRows } from "./palette-rows.js";

const PROJECTS: ProjectListItem[] = [
  { slug: "atlas", name: "Atlas checkout", aliases: ["الدفع الجديد"], status: "at-risk" },
  { slug: "old", name: "Old work", aliases: [], status: "done", archived: true },
];
const COMMANDS = [
  { id: "go.timeline" as const, label: "Go to Timeline" },
  { id: "project.new" as const, label: "New project" },
];
const kinds = (rows: ReturnType<typeof paletteRows>) =>
  rows.map((r) =>
    r.kind === "command" ? r.id : r.kind === "project" ? `#${r.project.slug}` : `?${r.text}`,
  );

describe("paletteCommands", () => {
  it("offers the actions something shown handles, in order, then New project", () => {
    const handled = new Set<ShortcutId>(["undo", "go.capture", "list.resolve", "project.rename"]);
    expect(paletteCommands((id) => handled.has(id))).toEqual([
      "go.capture",
      "project.rename",
      "undo",
      "project.new",
    ]);
  });

  it("never offers row actions or the palette itself", () => {
    const listed: readonly string[] = PALETTE_ACTIONS;
    for (const id of [
      "list.resolve",
      "list.trash",
      "problems.reveal",
      "palette.open",
      "entry.save",
    ]) {
      expect(listed).not.toContain(id);
    }
  });
});

describe("paletteRows", () => {
  it("lists commands, then projects (archived last as given), and no search when empty", () => {
    expect(kinds(paletteRows(COMMANDS, PROJECTS, "  "))).toEqual([
      "go.timeline",
      "project.new",
      "#atlas",
      "#old",
    ]);
  });

  it("filters both groups by what is typed, ignoring case, and ends with a search for it", () => {
    expect(kinds(paletteRows(COMMANDS, PROJECTS, " TIME "))).toEqual(["go.timeline", "?TIME"]);
    expect(kinds(paletteRows(COMMANDS, PROJECTS, "atlas"))).toEqual(["#atlas", "?atlas"]);
    expect(kinds(paletteRows(COMMANDS, PROJECTS, "project"))).toEqual(["project.new", "?project"]);
  });

  it("matches Arabic aliases without diacritics, and still offers the search", () => {
    expect(kinds(paletteRows(COMMANDS, PROJECTS, "الدَّفع"))).toEqual(["#atlas", "?الدَّفع"]);
    expect(kinds(paletteRows(COMMANDS, PROJECTS, "zzz"))).toEqual(["?zzz"]);
  });
});
