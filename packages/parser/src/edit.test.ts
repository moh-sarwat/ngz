// Editing saved entries in a temp copy of examples/vault (ADR-0023 §4). Nothing here uses
// AI, so these tests are the AI-off path.
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { EntryFrontmatter } from "@ngz/contracts";
import { readEntry } from "@ngz/core";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { captureEntry, loadCaptureVault } from "./capture.js";
import { editEntry, readEntryForEdit, rebuildText } from "./edit.js";

const example = join(import.meta.dirname, "../../../examples/vault");
const captured = new Date(2026, 11, 3, 10, 14, 30); // Thursday 3 December 2026, local time
const later = new Date(2026, 11, 3, 11, 0, 0);

let vault: string;

beforeEach(async () => {
  vault = await mkdtemp(join(tmpdir(), "ngz-edit-"));
  await cp(example, vault, { recursive: true });
});

afterEach(async () => {
  await rm(vault, { recursive: true, force: true });
});

async function capture(line: string) {
  return captureEntry(await loadCaptureVault(vault), line, { source: "typed", now: captured });
}

async function forEdit(path: string) {
  return readEntryForEdit(await loadCaptureVault(vault), path);
}

async function edit(path: string, hash: string | null, text: string, now = later) {
  return editEntry(await loadCaptureVault(vault), { path, hash }, text, now);
}

async function entryFiles(): Promise<string[]> {
  const list = await readdir(join(vault, "entries"), { recursive: true });
  return list.filter((f) => f.endsWith(".md")).sort();
}

const fieldsOf = (e: EntryFrontmatter) => ({
  type: e.type,
  project: e.project,
  occurred: e.occurred,
  people: e.people ?? [],
  owner: e.owner,
  due: e.due,
  tags: e.tags ?? [],
});

describe("rebuildText", () => {
  it("puts the fields back as tokens after the body, without repeating a mention", async () => {
    const saved = await capture(
      "#atlas !a send the contract @sara @omar ^yesterday due:fri +legal",
    );
    const read = await forEdit(saved.path);
    expect(read.text).toBe(
      "send the contract @sara @omar #atlas !action ^2026-12-02 due:2026-12-04 +legal",
    );
  });

  it("writes the clock time of ^ only when one was said", async () => {
    const saved = await capture("!n call ^yesterday 3pm");
    expect((await forEdit(saved.path)).text).toBe("call !note ^2026-12-02 15:00");
  });

  it("writes no ^ when the entry happened when it was logged", async () => {
    const saved = await capture("!d go with option B");
    expect((await forEdit(saved.path)).text).toBe("go with option B !decision");
  });

  it("adds people the body does not mention, and keeps lines", async () => {
    const vaultData = await loadCaptureVault(vault);
    const entry: EntryFrontmatter = {
      v: 1,
      id: "01JF0000000000000000000000",
      type: "note",
      occurred: "2026-12-03T10:00:00+03:00",
      created: "2026-12-03T10:00:00+03:00",
      people: ["sara", "omar"],
      source: "cli",
    };
    expect(rebuildText(vaultData, entry, "first line\nwith @سارة\n")).toBe(
      "first line\nwith @سارة !note @omar",
    );
  });

  it("does not write a system type, which an edit cannot change", async () => {
    const vaultData = await loadCaptureVault(vault);
    const entry: EntryFrontmatter = {
      v: 1,
      id: "01JF0000000000000000000000",
      type: "status",
      status: "at-risk",
      project: "atlas",
      occurred: "2026-12-03T10:00:00+03:00",
      created: "2026-12-03T10:00:00+03:00",
      source: "typed",
    };
    expect(rebuildText(vaultData, entry, "slipping\n")).toBe("slipping #atlas");
  });
});

describe("editEntry", () => {
  it("keeps !status typed into a plain entry in the text, never making it a status", async () => {
    const saved = await capture("#atlas !n vendor late");
    const read = await forEdit(saved.path);
    await edit(saved.path, read.hash, "#atlas !status at risk vendor late");
    const after = await readEntry(vault, saved.path);
    if (!after.ok) throw new Error("not read");
    expect(after.file.data.type).toBe("note");
    expect(after.file.data.status).toBeUndefined();
    expect(after.file.body).toBe("!status at risk vendor late\n");
  });

  it("saves over the same file, keeping id, created, source and unknown keys", async () => {
    const saved = await capture("#atlas !r vendor might slip +legal");
    const path = join(vault, saved.path);
    await writeFile(
      path,
      (await readFile(path, "utf8")).replace("source: typed", "source: typed\nmine: kept"),
    );
    const read = await forEdit(saved.path);
    const done = await edit(saved.path, read.hash, "#harbor !b vendor is stuck @omar");
    expect(done.changed).toBe(true);
    expect(done.path).toBe(saved.path);
    const after = await readEntry(vault, saved.path);
    if (!after.ok) throw new Error("not read");
    expect(after.file.body).toBe("vendor is stuck @omar\n");
    expect(after.file.data).toMatchObject({
      id: saved.entry.id,
      created: saved.entry.created,
      occurred: saved.entry.created,
      source: "typed",
      type: "blocker",
      project: "harbor",
      people: ["omar"],
      parse: { by: "user", reviewed: true },
      mine: "kept",
    });
    expect(after.file.data.tags).toBeUndefined();
    expect(after.file.data.edited).toBe(`2026-12-03T11:00:00${saved.entry.created.slice(19)}`);
  });

  it("makes no second file", async () => {
    const saved = await capture("!n first");
    const before = await entryFiles();
    const read = await forEdit(saved.path);
    await edit(saved.path, read.hash, "!n second");
    expect(await entryFiles()).toEqual(before);
  });

  it("leaves the file alone when the text gives the entry back as it was, reviewed", async () => {
    const saved = await capture("#atlas !d go with B");
    const bytes = await readFile(join(vault, saved.path), "utf8");
    const read = await forEdit(saved.path);
    // Typed as tokens, so already reviewed: nothing changes, not even `parse`.
    const done = await edit(saved.path, read.hash, read.text);
    expect(done.changed).toBe(false);
    expect(await readFile(join(vault, saved.path), "utf8")).toBe(bytes);
  });

  it("confirms fields the rules found, without setting edited when nothing else changed", async () => {
    const saved = await capture("we decided on option B for #atlas");
    expect(saved.entry.parse).toEqual({ by: "rules", reviewed: false });
    const read = await forEdit(saved.path);
    const done = await edit(saved.path, read.hash, read.text);
    expect(done.changed).toBe(true);
    expect(done.entry.parse).toEqual({ by: "user", reviewed: true });
    expect(done.entry.edited).toBeUndefined();
    expect(fieldsOf(done.entry)).toEqual(fieldsOf(saved.entry));
  });

  it("keeps occurred to the second while ^ is left as rebuilt, and resets it when removed", async () => {
    const saved = await capture("!n call ^yesterday");
    const read = await forEdit(saved.path);
    const kept = await edit(saved.path, read.hash, `${read.text} more`);
    expect(kept.entry.occurred).toBe(saved.entry.occurred);
    const again = await forEdit(saved.path);
    const gone = await edit(saved.path, again.hash, "!n call");
    expect(gone.entry.occurred).toBe(saved.entry.created);
  });

  it("reads a new ^ against now", async () => {
    const saved = await capture("!n call");
    const read = await forEdit(saved.path);
    const done = await edit(saved.path, read.hash, "!n call ^2026-11-30 09:00");
    expect(done.entry.occurred.slice(0, 16)).toBe("2026-11-30T09:00");
  });

  it("refuses a file that changed on disk since it was read, and leaves it", async () => {
    const saved = await capture("!n first");
    const read = await forEdit(saved.path);
    const path = join(vault, saved.path);
    const changed = (await readFile(path, "utf8")).replace("first", "changed elsewhere");
    await writeFile(path, changed);
    await expect(edit(saved.path, read.hash, "!n mine")).rejects.toMatchObject({
      code: "VAULT_FILE_CHANGED",
    });
    expect(await readFile(path, "utf8")).toBe(changed);
  });

  it("refuses a file that no longer parses", async () => {
    const saved = await capture("!n first");
    const read = await forEdit(saved.path);
    await writeFile(join(vault, saved.path), "---\nnot: [valid\n---\nx\n");
    await expect(edit(saved.path, read.hash, "!n mine")).rejects.toMatchObject({
      code: "VAULT_FILE_INVALID",
    });
  });

  it("says a file that is gone is not found, not broken", async () => {
    const saved = await capture("!n first");
    await rm(join(vault, saved.path));
    await expect(forEdit(saved.path)).rejects.toMatchObject({ code: "VAULT_FILE_NOT_FOUND" });
  });

  it("refuses empty text", async () => {
    const saved = await capture("!n first");
    const read = await forEdit(saved.path);
    await expect(edit(saved.path, read.hash, "  \n ")).rejects.toMatchObject({
      code: "VAULT_DATA_INVALID",
    });
  });

  it("keeps a system type and its status", async () => {
    const entry: EntryFrontmatter = {
      v: 1,
      id: "01JF0000000000000000000000",
      type: "status",
      status: "at-risk",
      project: "atlas",
      occurred: "2026-12-03T10:00:00+03:00",
      created: "2026-12-03T10:00:00+03:00",
      source: "typed",
    };
    const rel = "entries/2026/12/2026-12-03T1000_status_01JF000000.md";
    const yaml = Object.entries(entry)
      .map(([k, v]) => `${k}: ${String(v)}`)
      .join("\n");
    await writeFile(join(vault, rel), `---\n${yaml}\n---\nslipping\n`);
    const read = await forEdit(rel);
    const done = await edit(rel, read.hash, `${read.text} !d badly`);
    expect(done.entry).toMatchObject({ type: "status", status: "at-risk", project: "atlas" });
  });

  it("adds new people to people.yaml", async () => {
    const saved = await capture("!n first");
    const read = await forEdit(saved.path);
    const done = await edit(saved.path, read.hash, "!n met @layla");
    expect(done.peopleAdded).toEqual(["layla"]);
    expect(await readFile(join(vault, "people.yaml"), "utf8")).toContain("layla");
  });
});

describe("rebuilt text round-trips", () => {
  const words = fc.constantFrom("contract", "vendor", "review", "عقد", "المورد", "مراجعة");
  const line = fc.record({
    body: fc.array(words, { minLength: 1, maxLength: 4 }).map((w) => w.join(" ")),
    project: fc.constantFrom(undefined, "atlas", "harbor"),
    type: fc.constantFrom("update", "blocker", "decision", "action", "waiting", "note"),
    people: fc.subarray(["sara", "omar"]),
    tags: fc.subarray(["legal", "q4", "ops"]),
    daysAgo: fc.constantFrom(undefined, 0, 1, 5),
    time: fc.constantFrom(undefined, "09:30", "15:00"),
    dueIn: fc.constantFrom(undefined, 1, 7),
  });

  it("gives back every field when saved unchanged", async () => {
    const vaultData = await loadCaptureVault(vault);
    let run = 0;
    await fc.assert(
      fc.asyncProperty(line, async (l) => {
        const parts = [l.body, `!${l.type}`];
        if (l.project !== undefined) parts.push(`#${l.project}`);
        for (const p of l.people) parts.push(`@${p}`);
        for (const t of l.tags) parts.push(`+${t}`);
        if (l.daysAgo !== undefined) {
          parts.push(`^-${l.daysAgo}d${l.time === undefined ? "" : ` ${l.time}`}`);
        }
        if (l.dueIn !== undefined) parts.push(`due:+${l.dueIn}d`);
        // A new minute for each run, so ids and file names differ.
        const now = new Date(captured.getTime() + ++run * 60_000);
        const saved = await captureEntry(vaultData, parts.join(" "), { source: "typed", now });
        const read = await readEntryForEdit(vaultData, saved.path);
        const done = await editEntry(vaultData, read, read.text, later);
        expect(fieldsOf(done.entry)).toEqual(fieldsOf(saved.entry));
        const after = await readEntry(vault, saved.path);
        expect(after.ok && after.file.body).toBe(`${saved.parse.text}\n`);
      }),
      { numRuns: 40 },
    );
  });
});
