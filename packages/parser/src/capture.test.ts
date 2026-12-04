// Saves lines into a temp copy of examples/vault. Nothing here uses AI: capture is tokens and
// rules only, so these tests are the AI-off path.
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CaptureHint, EntryFrontmatter } from "@ngz/contracts";
import { readEntry } from "@ngz/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { captureEntry, FALLBACK_TYPE, loadCaptureVault } from "./capture.js";

const example = join(import.meta.dirname, "../../../examples/vault");
const now = new Date(2026, 11, 3, 10, 14, 30); // Thursday 3 December 2026, local time

let vault: string;

beforeEach(async () => {
  vault = await mkdtemp(join(tmpdir(), "ngz-capture-"));
  await cp(example, vault, { recursive: true });
});

afterEach(async () => {
  await rm(vault, { recursive: true, force: true });
});

async function capture(line: string, source: "cli" | "typed" = "typed") {
  return captureEntry(await loadCaptureVault(vault), line, { source, now });
}

describe("captureEntry", () => {
  it("saves the entry on disk, as written, with the given source", async () => {
    const saved = await capture("#atlas !b risk review redone @sara +legal");
    const read = await readEntry(vault, saved.path);
    expect(read.ok && read.file.data).toEqual(saved.entry);
    expect(read.ok && read.file.body).toBe("risk review redone @sara\n");
    expect(saved.entry).toMatchObject({
      type: "blocker",
      project: "atlas",
      source: "typed",
      parse: { by: "tokens", reviewed: true },
    });
    expect(saved.hints).toEqual([]);
    expect(EntryFrontmatter.safeParse(saved.entry).success).toBe(true);
  });

  it("saves the fallback type in the Inbox when nothing names a type or project", async () => {
    const saved = await capture("met the harbour team yesterday", "cli");
    expect(saved.entry).toMatchObject({ type: FALLBACK_TYPE, source: "cli" });
    expect(saved.entry.project).toBeUndefined();
    expect(saved.hints).toEqual([
      { code: "PROJECT_SUGGESTED", project: "harbor" },
      { code: "TYPE_DEFAULTED", type: "note" },
    ]);
  });

  it.each<[string, CaptureHint[]]>([
    ["!n #nope hi", [{ code: "PROJECT_NOT_MATCHED", raw: "#nope" }]],
    [
      "!zz hi",
      [
        { code: "TYPE_NOT_MATCHED", raw: "!zz" },
        { code: "TYPE_DEFAULTED", type: "note" },
      ],
    ],
    ["!n hi ^blorp", [{ code: "DATE_UNREADABLE", raw: "^blorp" }]],
    ["!a hi due:fri due:mon", [{ code: "DUE_SECOND", raw: "due:mon" }]],
    [
      "!u hi due:fri",
      [
        {
          code: "DUE_NOT_ON_TYPE",
          raw: "due:fri",
          type: "update",
          dueTypes: [
            { key: "action", letter: "a" },
            { key: "waiting", letter: "w" },
          ],
        },
      ],
    ],
    [
      "hi due:fri",
      [
        {
          code: "DUE_NO_TYPE",
          raw: "due:fri",
          dueTypes: [
            { key: "action", letter: "a" },
            { key: "waiting", letter: "w" },
          ],
        },
        { code: "TYPE_DEFAULTED", type: "note" },
      ],
    ],
  ])("hints for %s", async (line, hints) => {
    const saved = await capture(line);
    expect(saved.hints).toEqual(hints);
    for (const hint of saved.hints) expect(CaptureHint.safeParse(hint).success).toBe(true);
  });

  it("adds new @people to people.yaml and says which", async () => {
    const saved = await capture("!n lunch with @lina and @sara");
    expect(saved.peopleAdded).toEqual(["lina"]);
    expect(await readFile(join(vault, "people.yaml"), "utf8")).toContain("handle: lina");
  });

  it("saves the entry when people.yaml is broken, warns, and leaves the file alone", async () => {
    await writeFile(join(vault, "people.yaml"), "- {handle: [\n");
    const context = await loadCaptureVault(vault);
    expect(context.warnings).toMatchObject([
      { code: "PEOPLE_UNREADABLE", problem: { path: "people.yaml" } },
    ]);
    const saved = await captureEntry(context, "!n call @sara", { source: "typed", now });
    expect((await readEntry(vault, saved.path)).ok).toBe(true);
    expect(saved.warnings).toMatchObject([{ code: "PEOPLE_NOT_SAVED" }]);
    expect(await readFile(join(vault, "people.yaml"), "utf8")).toBe("- {handle: [\n");
  });

  it("refuses to load a vault whose types.yaml is broken", async () => {
    await writeFile(join(vault, "types.yaml"), "- {key: [\n");
    await expect(loadCaptureVault(vault)).rejects.toMatchObject({ code: "VAULT_FILE_INVALID" });
  });

  it("refuses an empty line", async () => {
    await expect(capture("   ")).rejects.toMatchObject({ code: "VAULT_DATA_INVALID" });
  });
});
