// Property: after any sequence of file changes, each followed by update() of the path that
// changed, the index holds exactly what a full reindex of the same vault would give, and
// so does the derived state (open loops, project status, Inbox).
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import fc from "fast-check";
import { expect, it } from "vitest";
import { scanVault } from "./scan.js";
import { VaultIndex } from "./vault-index.js";

const example = join(dirname(fileURLToPath(import.meta.url)), "../../../examples/vault");

const entryPaths = [
  "entries/2026/01/a.md",
  "entries/2026/01/b.md",
  "entries/2026/02/c.md",
  "entries/2026/02/ملاحظة.md",
  "entries/loose.md",
  "entries/2026/12/2026-12-02T1420_blocker_01JE8ZK3QF.md",
];
const projectPaths = ["projects/atlas.md", "projects/harbor.md", "projects/kite.md"];
const folders = ["entries/2026/01", "entries/2026", "entries", "projects"];
const ids = [
  "01JE8ZK3QF7Y2M4N6P8R0T2V4W",
  "01JEB0000000000000000000AA",
  "01JEB0000000000000000000AB",
];
const slugs = ["atlas", "harbor", "kite"];
const handles = ["sara", "omar", "zed"];
const words = ["payment", "zebra", "الدفع", "مراجعة", "okapi"];
/** Entry kinds: plain, a loop, one that resolves another id, and a project status. */
const kinds = ["note", "risk", "resolution", "status"] as const;

type Op =
  | {
      op: "entry";
      path: string;
      kind: (typeof kinds)[number];
      id: string;
      project: string | null;
      person: string | null;
      word: string;
    }
  | { op: "project"; path: string; slug: string; owner: string | null; word: string }
  | { op: "broken"; path: string; word: string }
  | { op: "remove"; path: string }
  | { op: "folder"; path: string }
  | { op: "people"; handles: string[] }
  | { op: "types"; noteIsLoop: boolean | null };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({
    op: fc.constant("entry" as const),
    path: fc.constantFrom(...entryPaths),
    kind: fc.constantFrom(...kinds),
    id: fc.constantFrom(...ids),
    project: fc.option(fc.constantFrom(...slugs, "nowhere")),
    person: fc.option(fc.constantFrom(...handles)),
    word: fc.constantFrom(...words),
  }),
  fc.record({
    op: fc.constant("project" as const),
    path: fc.constantFrom(...projectPaths),
    slug: fc.constantFrom(...slugs),
    owner: fc.option(fc.constantFrom(...handles)),
    word: fc.constantFrom(...words),
  }),
  fc.record({
    op: fc.constant("broken" as const),
    path: fc.constantFrom(...entryPaths, ...projectPaths),
    word: fc.constantFrom(...words),
  }),
  fc.record({
    op: fc.constant("remove" as const),
    path: fc.constantFrom(...entryPaths, ...projectPaths),
  }),
  fc.record({ op: fc.constant("folder" as const), path: fc.constantFrom(...folders) }),
  fc.record({
    op: fc.constant("people" as const),
    handles: fc.subarray(handles),
  }),
  // null writes an unusable types.yaml, so the built-in loop types apply (ADR-0009).
  fc.record({ op: fc.constant("types" as const), noteIsLoop: fc.option(fc.boolean()) }),
);

/** Applies one change to the vault and returns the path to pass to update(). */
async function apply(vault: string, change: Op): Promise<string> {
  const put = async (rel: string, text: string) => {
    await mkdir(dirname(join(vault, rel)), { recursive: true });
    await writeFile(join(vault, rel), text, "utf8");
  };
  switch (change.op) {
    case "entry": {
      const lines = ["---", "v: 1", `id: ${change.id}`, `type: ${change.kind}`];
      if (change.kind === "resolution") {
        lines.push(`resolves: ${ids.find((other) => other !== change.id)}`);
      }
      if (change.kind === "status") lines.push("status: at-risk");
      if (change.project !== null) lines.push(`project: ${change.project}`);
      if (change.person !== null) lines.push(`people: [${change.person}]`);
      lines.push(
        "occurred: 2026-12-03T09:00:00+03:00",
        "created: 2026-12-03T09:00:00+03:00",
        "source: typed",
        "---",
        `About ${change.word}.`,
        "",
      );
      await put(change.path, lines.join("\n"));
      return change.path;
    }
    case "project": {
      const owner = change.owner === null ? [] : [`owner: ${change.owner}`];
      const text = [
        "---",
        "v: 1",
        `slug: ${change.slug}`,
        `name: ${change.word}`,
        ...owner,
        "---",
        "",
      ];
      await put(change.path, text.join("\n"));
      return change.path;
    }
    case "broken":
      await put(change.path, `---\nv: [unclosed\n---\nBroken ${change.word}.\n`);
      return change.path;
    case "remove":
    case "folder":
      await rm(join(vault, change.path), { recursive: true, force: true });
      return change.path;
    case "people":
      await put(
        "people.yaml",
        change.handles.map((h) => `- {handle: ${h}, name: ${h}}\n`).join(""),
      );
      return "people.yaml";
    case "types":
      await put(
        "types.yaml",
        change.noteIsLoop === null
          ? "- {key: [unclosed\n"
          : `- {key: note, label: Note, label_ar: ملاحظة, letter: n, loop: ${change.noteIsLoop}}\n`,
      );
      return "types.yaml";
  }
}

/** Everything the index holds, in a fixed order. */
function dump(vault: string, index: VaultIndex) {
  const db = new Database(join(vault, ".ngz/index.sqlite"), { readonly: true });
  try {
    const all = (sql: string) => db.prepare(sql).all();
    return {
      entries: all("SELECT * FROM entries ORDER BY path"),
      projects: all("SELECT * FROM projects ORDER BY path"),
      search: all("SELECT path, kind, text FROM search ORDER BY path, kind"),
      loopTypes: all("SELECT key FROM loop_types ORDER BY key"),
      problems: index.problems(),
      openLoops: index.openLoops(),
      projectStates: index.projectStates(),
      inbox: index.inbox(),
    };
  } finally {
    db.close();
  }
}

it("leaves the index as a full reindex would, whatever the changes", async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(opArb, { minLength: 1, maxLength: 12 }), async (changes) => {
      const root = await mkdtemp(join(tmpdir(), "ngz-index-prop-"));
      const vault = join(root, "vault");
      await cp(example, vault, { recursive: true });
      const index = VaultIndex.open(vault);
      try {
        await index.reindex();
        for (const change of changes) {
          await index.update([await apply(vault, change)]);
          expect(index.problems()).toEqual((await scanVault(vault)).problems);
        }
        const incremental = dump(vault, index);
        await index.reindex();
        expect(incremental).toEqual(dump(vault, index));
      } finally {
        index.close();
        await rm(root, { recursive: true, force: true });
      }
    }),
    { numRuns: 40 },
  );
}, 120_000);
