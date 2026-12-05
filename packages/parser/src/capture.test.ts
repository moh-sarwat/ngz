// Saves lines into a temp copy of examples/vault. Nothing here uses AI: capture is tokens and
// rules only, so these tests are the AI-off path.
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CaptureHint, EntryFrontmatter } from "@ngz/contracts";
import { readEntry } from "@ngz/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { captureEntry, FALLBACK_TYPE, loadCaptureVault, previewEntry } from "./capture.js";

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

describe("previewEntry", () => {
  async function preview(line: string) {
    return previewEntry(await loadCaptureVault(vault), line, now);
  }

  it("gives the fields a save would set, with names and labels, and saves nothing", async () => {
    const before = await readFile(join(vault, "people.yaml"), "utf8");
    const p = await preview("#atlas !a ship it @sara @newbie due:fri ^yesterday +legal");
    expect(p).toEqual({
      project: { slug: "atlas", name: "Atlas checkout redesign", by: "tokens" },
      type: { key: "action", label: "Action", labelAr: "إجراء", by: "tokens" },
      people: ["sara", "newbie"],
      tags: ["legal"],
      when: { value: "2026-12-02", by: "tokens" },
      due: { value: "2026-12-04", by: "tokens" },
      hints: [],
    });
    expect(await readFile(join(vault, "people.yaml"), "utf8")).toBe(before);
  });

  it("marks fields the rules found in the words", async () => {
    const p = await preview("we decided on the new checkout");
    expect(p.project).toMatchObject({ slug: "atlas", by: "rules" });
    expect(p.type).toMatchObject({ key: "decision", by: "rules" });
  });

  it("offers an unknown #name as a new project, with the hint a save gives", async () => {
    const p = await preview("!n #Orchard kickoff");
    expect(p.newProject).toBe("Orchard");
    expect(p.hints).toEqual([{ code: "PROJECT_NOT_MATCHED", raw: "#Orchard" }]);
  });

  it("offers an Arabic #name too", async () => {
    expect((await preview("#بستان بدأنا")).newProject).toBe("بستان");
  });

  it("offers no project when one is already set", async () => {
    expect((await preview("#atlas #orchard hi")).newProject).toBeUndefined();
  });

  it("offers no project for a name that matches more than one", async () => {
    await writeFile(
      join(vault, "projects/till.md"),
      "---\nv: 1\nslug: till\nname: Till\naliases: [checkout]\narchived: false\n---\n",
    );
    const p = await preview("#checkout hi");
    expect(p.project).toBeUndefined();
    expect(p.newProject).toBeUndefined();
    expect(p.hints).toContainEqual({ code: "PROJECT_NOT_MATCHED", raw: "#checkout" });
  });

  it("gives a system type's key as its label", async () => {
    const p = await preview("!status #atlas on track");
    expect(p.type).toEqual({ key: "status", label: "status", labelAr: "status", by: "tokens" });
  });

  it("gives nothing for empty text", async () => {
    expect(await preview("  \n ")).toEqual({ people: [], tags: [], hints: [] });
  });

  it("reads tokens on every line of a multi-line entry", async () => {
    const p = await preview("kickoff notes\n#harbor !m @sara");
    expect(p.project?.slug).toBe("harbor");
    expect(p.type?.key).toBe("meeting");
    expect(p.people).toEqual(["sara"]);
  });
});

describe("two saves in one millisecond", () => {
  it("both land, in two files, with different ids", async () => {
    const context = await loadCaptureVault(vault);
    const a = await captureEntry(context, "!n first", { source: "typed", now });
    const b = await captureEntry(context, "!n second", { source: "typed", now });
    expect(b.path).not.toBe(a.path);
    expect(b.entry.id).not.toBe(a.entry.id);
    expect(b.entry.created).toBe(a.entry.created);
    const read = await readEntry(vault, a.path);
    expect(read.ok && read.file.body).toBe("first\n");
  });

  it("many at once all land, and none replaces another", async () => {
    const context = await loadCaptureVault(vault);
    const saved = [];
    for (let i = 0; i < 5; i++) {
      saved.push(await captureEntry(context, `!n line ${i}`, { source: "cli", now }));
    }
    expect(new Set(saved.map((s) => s.path)).size).toBe(5);
    for (const [i, s] of saved.entries()) {
      const read = await readEntry(vault, s.path);
      expect(read.ok && read.file.body).toBe(`line ${i}\n`);
    }
  });
});

describe("!status and other system types (M1.7c)", () => {
  const preview = async (line: string) => previewEntry(await loadCaptureVault(vault), line, now);

  it("reads the status from the first words, which stay in the text as its note", async () => {
    const saved = await capture("#atlas !status at risk: vendor slipped a week");
    expect(saved.entry).toMatchObject({ type: "status", status: "at-risk", project: "atlas" });
    const read = await readEntry(vault, saved.path);
    expect(read.ok && read.file.body).toBe("at risk: vendor slipped a week\n");
    expect(saved.hints).toEqual([]);
    const p = await preview("#atlas !status متوقف بسبب المورد");
    expect(p.status).toBe("blocked");
  });

  it("saves a plain entry with a hint when no status follows, as with Pending", async () => {
    const saved = await capture("#atlas !status Pending");
    expect(saved.entry.type).toBe(FALLBACK_TYPE);
    expect(saved.entry.status).toBeUndefined();
    const read = await readEntry(vault, saved.path);
    expect(read.ok && read.file.body).toBe("!status Pending\n");
    expect(saved.hints).toContainEqual({ code: "STATUS_NOT_READ", raw: "!status" });
    expect((await preview("!status Pending")).status).toBeUndefined();
  });

  it("never saves a resolution typed in a line: it needs the loop it resolves", async () => {
    const saved = await capture("#atlas !resolution fixed it");
    expect(saved.entry.type).not.toBe("resolution");
    expect(saved.hints).toContainEqual({ code: "RESOLUTION_TYPED", raw: "!resolution" });
  });
});
