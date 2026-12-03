// Indexes a temp copy of examples/vault. Every index is closed before its folder is removed,
// since Windows will not delete an open file.
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
