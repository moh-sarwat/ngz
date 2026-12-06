// Indexes a temp copy of examples/vault. Every index is closed before its folder is removed,
// since Windows will not delete an open file.
import { cp, mkdir, mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { scanVault } from "./scan.js";
import { INDEX_SCHEMA_VERSION, VaultIndex } from "./vault-index.js";

const example = join(dirname(fileURLToPath(import.meta.url)), "../../../examples/vault");
const blockerPath = "entries/2026/12/2026-12-02T1420_blocker_01JE8ZK3QF.md";
const actionPath = "entries/2026/12/2026-12-01T1130_action_01JE1M2N5K.md";
const meetingPath = "entries/2026/12/2026-12-01T1130_meeting_01JE1M2N3P.md";

let root: string;
let vault: string;
const open: VaultIndex[] = [];

function openIndex(): VaultIndex {
  const index = VaultIndex.open(vault);
  open.push(index);
  return index;
}

function closeAll(): void {
  for (const index of open.splice(0)) index.close();
}

async function write(rel: string, text: string): Promise<void> {
  await mkdir(dirname(join(vault, rel)), { recursive: true });
  await writeFile(join(vault, rel), text, "utf8");
}

const paths = (index: VaultIndex, query: string) => index.search(query).map((h) => h.path);

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "ngz-index-"));
  vault = join(root, "خزنة vault");
  await cp(example, vault, { recursive: true });
});

afterEach(async () => {
  closeAll();
  await rm(root, { recursive: true, force: true });
});

describe("opening and rebuilding", () => {
  it("creates .ngz/index.sqlite in a folder with an Arabic name, then indexes the vault", async () => {
    const index = openIndex();
    expect(index.fresh).toBe(true);
    const counts = await index.reindex();
    expect(counts).toMatchObject({ projects: 2, unparsed: 0, problems: 0 });
    expect(counts.entries).toBeGreaterThanOrEqual(4);
    closeAll();

    const again = openIndex();
    expect(again.fresh).toBe(false);
    expect(paths(again, "payment")).toContain(blockerPath);
  });

  it("starts over when the schema version differs", async () => {
    await openIndex().reindex();
    closeAll();
    const db = new Database(join(vault, ".ngz/index.sqlite"));
    db.pragma(`user_version = ${INDEX_SCHEMA_VERSION + 1}`);
    db.close();

    const index = openIndex();
    expect(index.fresh).toBe(true);
    expect(index.search("payment")).toEqual([]);
  });

  it("replaces a damaged index file", async () => {
    await write(".ngz/index.sqlite", "this is not a database, it is plain text\n".repeat(200));
    const index = openIndex();
    expect(index.fresh).toBe(true);
    await index.reindex();
    expect(paths(index, "payment")).toContain(blockerPath);
  });

  it("drops files that left the vault and picks up new ones on reindex", async () => {
    const index = openIndex();
    await index.reindex();
    await rm(join(vault, blockerPath));
    const note = "entries/2026/12/2026-12-03T0900_note_01JEB00000.md";
    await write(
      note,
      [
        "---",
        "v: 1",
        "id: 01JEB0000000000000000000AA",
        "type: note",
        "occurred: 2026-12-03T09:00:00+03:00",
        "created: 2026-12-03T09:00:00+03:00",
        "source: typed",
        "---",
        "Zebra crossing near the office.",
        "",
      ].join("\n"),
    );
    await index.reindex();
    expect(paths(index, "risk review")).toEqual([]);
    expect(paths(index, "zebra")).toEqual([note]);
  });
});

describe("search", () => {
  let index: VaultIndex;

  beforeEach(async () => {
    index = openIndex();
    await index.reindex();
  });

  it("matches the start of words, every word required", () => {
    expect(paths(index, "pay").sort()).toEqual([actionPath, blockerPath, meetingPath].sort());
    expect(paths(index, "payment redone")).toEqual([blockerPath]);
    expect(paths(index, "ment")).toEqual([]);
  });

  it("finds projects by name, alias and slug", () => {
    expect(index.search("checkout redesign")).toEqual([
      { path: "projects/atlas.md", kind: "project" },
    ]);
  });

  it("finds an Arabic alias with or without the article, diacritics or alef forms", () => {
    for (const query of ["الدفع الجديد", "دفع", "الدَّفع", "ٱلدفع", "الدفـــع"]) {
      expect(paths(index, query), query).toEqual(["projects/atlas.md"]);
    }
  });

  it("finds Arabic words inside entries, with the article stripped", () => {
    const update = "entries/2026/12/2026-12-02T1710_update_01JE9C3D4E.md";
    expect(paths(index, "شريك اسبوع")).toEqual([update]);
    expect(paths(index, "جديد").sort()).toEqual([update, "projects/atlas.md"].sort());
  });

  it("treats FTS syntax in the query as text", () => {
    expect(() => index.search('pay" OR NEAR( *')).not.toThrow();
    expect(index.search("?!")).toEqual([]);
  });

  it("caps the number of hits", () => {
    expect(index.search("a", 2).length).toBeLessThanOrEqual(2);
  });
});

describe("searchEntries (ADR-0028)", () => {
  let index: VaultIndex;

  beforeEach(async () => {
    index = openIndex();
    await index.reindex();
  });

  it("gives matching entries only, newest happened first", () => {
    const found = index.searchEntries("pay");
    expect(found.entries.map((e) => e.path)).toEqual([blockerPath, actionPath, meetingPath]);
    expect(found.total).toBe(3);
    expect(found.unreadable).toBe(0);
    // A project matches "checkout" but is not an entry.
    expect(index.searchEntries("checkout redesign").entries).toEqual([]);
  });

  it("folds Arabic as search() does", () => {
    const update = "entries/2026/12/2026-12-02T1710_update_01JE9C3D4E.md";
    expect(index.searchEntries("الشريك").entries.map((e) => e.path)).toEqual([update]);
  });

  it("caps the entries but counts them all", () => {
    const found = index.searchEntries("pay", 1);
    expect(found.entries.map((e) => e.path)).toEqual([blockerPath]);
    expect(found.total).toBe(3);
  });

  it("is empty for a query with no words", () => {
    expect(index.searchEntries(" ?! ")).toEqual({ entries: [], total: 0, unreadable: 0 });
  });

  it("counts an entry file it cannot parse, without listing it", async () => {
    const broken = "entries/2026/12/2026-12-03T1000_note_broken.md";
    await write(broken, "---\nv: 1\nid: [unclosed\n---\nThe payment quokka.\n");
    await index.reindex();
    const found = index.searchEntries("quokka");
    expect(found).toEqual({ entries: [], total: 0, unreadable: 1 });
  });
});

describe("files with Problems", () => {
  it("keeps a file it cannot parse searchable as text, and lists its Problem", async () => {
    const broken = "entries/2026/12/2026-12-03T1000_note_broken.md";
    await write(broken, "---\nv: 1\nid: [unclosed\n---\nThe quokka budget is late.\n");
    const index = openIndex();
    const counts = await index.reindex();
    expect(counts.unparsed).toBe(1);
    expect(index.search("quokka")).toEqual([{ path: broken, kind: "unparsed" }]);
    expect(index.problems()).toEqual([
      expect.objectContaining({ path: broken, code: "YAML_INVALID" }),
    ]);
  });

  it("indexes both files that share an id (ADR-0007)", async () => {
    const copy = blockerPath.replace(".md", " (conflict).md");
    await write(copy, await readFile(join(vault, blockerPath), "utf8"));
    const index = openIndex();
    await index.reindex();
    expect(paths(index, "risk review").sort()).toEqual([blockerPath, copy].sort());
    // In the scan's order: " (conflict)" sorts before ".md".
    expect(index.problems().map((p) => [p.path, p.code])).toEqual([
      [copy, "DUPLICATE_ID"],
      [blockerPath, "DUPLICATE_ID"],
    ]);
  });
});

function noteText(id: string, body: string, extra: string[] = []): string {
  return [
    "---",
    "v: 1",
    `id: ${id}`,
    "type: note",
    ...extra,
    "occurred: 2026-12-03T09:00:00+03:00",
    "created: 2026-12-03T09:00:00+03:00",
    "source: typed",
    "---",
    body,
    "",
  ].join("\n");
}

describe("update by path", () => {
  const note = "entries/2026/12/2026-12-03T0900_note_01JEB00000.md";
  let index: VaultIndex;

  beforeEach(async () => {
    index = openIndex();
    await index.reindex();
  });

  it("adds, edits and removes one entry", async () => {
    await write(note, noteText("01JEB0000000000000000000AA", "Zebra crossing near the office."));
    await index.update([note]);
    expect(paths(index, "zebra")).toEqual([note]);

    await write(note, noteText("01JEB0000000000000000000AA", "Giraffe crossing instead."));
    await index.update([note]);
    expect(paths(index, "zebra")).toEqual([]);
    expect(paths(index, "giraffe")).toEqual([note]);

    await rm(join(vault, note));
    await index.update([note]);
    expect(paths(index, "giraffe")).toEqual([]);
  });

  it("accepts  separators and repeated paths", async () => {
    await write(note, noteText("01JEB0000000000000000000AA", "Zebra crossing."));
    await index.update([note.replaceAll("/", "\\"), note]);
    expect(paths(index, "zebra")).toEqual([note]);
  });

  it("removes everything under a folder that was deleted", async () => {
    await rm(join(vault, "entries/2026/12"), { recursive: true });
    await index.update(["entries/2026/12"]);
    expect(paths(index, "pay")).toEqual([]);
    expect(paths(index, "atlas")).toEqual(["projects/atlas.md"]);
  });

  it("does not touch a folder whose name only starts the same", async () => {
    const twin = "entries/2026/12b/2026-12-03T0900_note_01JEB00000.md";
    await write(twin, noteText("01JEB0000000000000000000AA", "Zebra twin."));
    await index.update([twin]);
    await rm(join(vault, "entries/2026/12"), { recursive: true });
    await index.update(["entries/2026/12"]);
    expect(paths(index, "zebra")).toEqual([twin]);
  });

  it("picks up a folder that was moved in", async () => {
    await write("entries/2027/01/a.md", noteText("01JEB0000000000000000000AA", "Okapi one."));
    await write("entries/2027/01/b.md", noteText("01JEB0000000000000000000AB", "Okapi two."));
    await index.update(["entries/2027"]);
    expect(paths(index, "okapi").sort()).toEqual(["entries/2027/01/a.md", "entries/2027/01/b.md"]);
  });

  it("ignores files NGZ does not index", async () => {
    await write(".trash/2026/x.md", noteText("01JEB0000000000000000000AA", "Zebra trash."));
    await write("entries/.hidden/x.md", noteText("01JEB0000000000000000000AB", "Zebra hidden."));
    await write("projects/sub/x.md", "---\nv: 1\nslug: x\nname: Zebra\n---\n");
    await index.update([".trash/2026/x.md", "entries/.hidden/x.md", "projects/sub", "notes.txt"]);
    expect(paths(index, "zebra")).toEqual([]);
  });

  it("refuses a path outside the vault", async () => {
    await expect(index.update(["../elsewhere.md"])).rejects.toMatchObject({
      code: "VAULT_PATH_OUTSIDE",
    });
  });

  it("raises and clears a duplicate id on the other file too", async () => {
    const copy = blockerPath.replace(".md", " (conflict).md");
    await write(copy, await readFile(join(vault, blockerPath), "utf8"));
    await index.update([copy]);
    expect(index.problems().map((p) => p.path)).toEqual([copy, blockerPath]);

    await rm(join(vault, copy));
    await index.update([copy]);
    expect(index.problems()).toEqual([]);
  });

  it("flags entries when their project file goes, and clears them when it comes back", async () => {
    const harbor = await readFile(join(vault, "projects/harbor.md"), "utf8");
    await rm(join(vault, "projects/harbor.md"));
    await index.update(["projects/harbor.md"]);
    const missing = index.problems();
    expect(missing.length).toBeGreaterThan(0);
    expect(missing.every((p) => p.code === "PROJECT_MISSING")).toBe(true);

    await write("projects/harbor.md", harbor);
    await index.update(["projects/harbor.md"]);
    expect(index.problems()).toEqual([]);
  });

  it("rechecks entries when people.yaml or types.yaml changes", async () => {
    await write("people.yaml", "- {handle: omar, name: Omar Khalil}\n");
    await index.update(["people.yaml"]);
    expect(new Set(index.problems().map((p) => p.code))).toEqual(new Set(["PERSON_UNKNOWN"]));

    await write("types.yaml", "- [not, a, type]\n");
    await index.update(["types.yaml"]);
    expect(index.problems()).toContainEqual(
      expect.objectContaining({ path: "types.yaml", code: "SCHEMA_INVALID" }),
    );
  });

  it("keeps a file that stops parsing searchable, and drops its Problem once fixed", async () => {
    await write(note, "---\nid: [unclosed\n---\nThe quokka budget.\n");
    await index.update([note]);
    expect(index.search("quokka")).toEqual([{ path: note, kind: "unparsed" }]);
    expect(index.problems()).toEqual([
      expect.objectContaining({ path: note, code: "YAML_INVALID" }),
    ]);

    await write(note, noteText("01JEB0000000000000000000AA", "The quokka budget."));
    await index.update([note]);
    expect(index.search("quokka")).toEqual([{ path: note, kind: "entry" }]);
    expect(index.problems()).toEqual([]);
  });

  it("applies overlapping updates in the order they were asked for", async () => {
    // The first update may read either version; the second starts only after it is written,
    // so the index ends with the newer text whatever the timing.
    await write(note, noteText("01JEB0000000000000000000AA", "Zebra first."));
    const first = index.update([note]);
    await write(note, noteText("01JEB0000000000000000000AA", "Giraffe second."));
    const second = index.update([note]);
    await Promise.all([first, second]);
    expect(paths(index, "giraffe")).toEqual([note]);
    expect(paths(index, "zebra")).toEqual([]);
  });
});

describe("Problems", () => {
  it("match a scan of the vault", async () => {
    await write(
      "entries/2026/12/x.md",
      noteText("01JE8ZK3QF7Y2M4N6P8R0T2V4W", "Shares an id.", [
        "project: nowhere",
        "people: [zed]",
      ]),
    );
    await write("entries/2026/12/y.md", "no frontmatter here\n");
    const index = openIndex();
    await index.reindex();
    expect(index.problems()).toEqual((await scanVault(vault)).problems);
  });
});

describe("refresh", () => {
  const note = "entries/2026/12/2026-12-03T0900_note_01JEB00000.md";

  /** Everything a reader of the index can see. */
  function view(index: VaultIndex) {
    return {
      entries: index.entries(),
      problems: index.problems(),
      loops: index.openLoops(),
      states: index.projectStates(),
      search: paths(index, "crossing"),
    };
  }

  /** What a full reindex of the vault as it is now gives. */
  async function rebuilt() {
    await rm(join(vault, ".ngz"), { recursive: true, force: true });
    const index = openIndex();
    await index.reindex();
    const seen = view(index);
    index.close();
    open.splice(open.indexOf(index), 1);
    return seen;
  }

  it("fills an index that was never filled", async () => {
    const index = openIndex();
    expect(await index.refresh()).toMatchObject({ rebuilt: true });
    expect(index.entries().length).toBeGreaterThanOrEqual(4);
  });

  it("re-reads nothing when nothing changed", async () => {
    const index = openIndex();
    await index.reindex();
    expect(await index.refresh()).toEqual({ changed: 0, rebuilt: false });
  });

  it("finds files added, edited and removed outside NGZ, as a reindex would", async () => {
    const index = openIndex();
    await index.reindex();

    await write(
      note,
      noteText("01JEB0000000000000000000AA", "Zebra crossing.", ["project: atlas"]),
    );
    await rm(join(vault, blockerPath));
    await write("people.yaml", "- {handle: omar, name: Omar Khalil}\n");
    expect(await index.refresh()).toEqual({ changed: 3, rebuilt: false });
    const after = view(index);
    expect(after.search).toEqual([note]);
    expect(after.entries.map((e) => e.path)).not.toContain(blockerPath);
    closeAll();
    expect(after).toEqual(await rebuilt());
  });

  it("sees an edit that keeps the size when the modified time moves", async () => {
    await write(note, noteText("01JEB0000000000000000000AA", "Zebra crossing."));
    const index = openIndex();
    await index.reindex();
    await write(note, noteText("01JEB0000000000000000000AA", "Lemur crossing."));
    const later = new Date(Date.now() + 5_000);
    await utimes(join(vault, note), later, later);
    expect(await index.refresh()).toEqual({ changed: 1, rebuilt: false });
    expect(index.search("lemur").map((h) => h.path)).toEqual([note]);
  });

  it("rebuilds when many files changed", async () => {
    const index = openIndex();
    await index.reindex();
    for (let n = 0; n < 201; n++) {
      const id = `01JEB${String(n).padStart(21, "0")}`;
      await write(`entries/2026/10/n${n}.md`, noteText(id, `Bulk ${n}.`));
    }
    expect(await index.refresh()).toEqual({ changed: 201, rebuilt: true });
    expect(index.entries().length).toBeGreaterThanOrEqual(205);
  });
});

describe("entries", () => {
  it("lists every entry newest first, or one project's", async () => {
    const index = openIndex();
    await index.reindex();
    const all = index.entries();
    const times = all.map((e) => Date.parse(e.occurred));
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(all.some((e) => e.project === undefined)).toBe(true);
    const harbor = index.entries({ project: "harbor" });
    expect(harbor.length).toBeGreaterThan(0);
    expect(harbor.every((e) => e.project === "harbor")).toBe(true);
    expect(index.entries({ project: "nowhere" })).toEqual([]);
  });
});
