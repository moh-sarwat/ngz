// Scans a temp copy of examples/vault, then breaks it one way at a time.
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isUnusableFile } from "@ngz/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { scanVault } from "./scan.js";

const example = join(dirname(fileURLToPath(import.meta.url)), "../../../examples/vault");
const blockerPath = "entries/2026/12/2026-12-02T1420_blocker_01JE8ZK3QF.md";
const actionPath = "entries/2026/12/2026-12-01T1130_action_01JE1M2N5K.md";

let vault: string;

beforeEach(async () => {
  vault = await mkdtemp(join(tmpdir(), "ngz-scan-"));
  await cp(example, vault, { recursive: true });
});

afterEach(async () => {
  await rm(vault, { recursive: true, force: true });
});

async function write(rel: string, text: string): Promise<void> {
  await mkdir(dirname(join(vault, rel)), { recursive: true });
  await writeFile(join(vault, rel), text, "utf8");
}

async function edit(rel: string, from: string | RegExp, to: string): Promise<void> {
  const text = await readFile(join(vault, rel), "utf8");
  const changed = text.replace(from, to);
  expect(changed).not.toBe(text);
  await writeFile(join(vault, rel), changed, "utf8");
}

/** A valid entry with the given extra frontmatter lines. */
function entry(id: string, lines: string[] = []): string {
  return [
    "---",
    "v: 1",
    `id: ${id}`,
    "type: note",
    "occurred: 2026-12-03T09:00:00+03:00",
    "created: 2026-12-03T09:00:00+03:00",
    "source: typed",
    ...lines,
    "---",
    "text",
    "",
  ].join("\n");
}

const ID = "01JEB0000000000000000000AA";

describe("scanning the example vault", () => {
  it("reads every file and finds no Problems", async () => {
    const scan = await scanVault(vault);
    expect(scan.problems).toEqual([]);
    expect(scan.config?.data.format).toBe(2);
    expect(scan.types?.data.length).toBe(10);
    expect(scan.people?.data.map((p) => p.handle)).toEqual(["sara", "omar"]);
    expect(scan.projects.map((p) => p.path)).toEqual(["projects/atlas.md", "projects/harbor.md"]);
    expect(scan.entries).toHaveLength(8);
    expect(scan.entries.map((e) => e.path)).toEqual(scan.entries.map((e) => e.path).sort());
  });

  it("throws VAULT_NOT_FOUND without ngz.yaml", async () => {
    await rm(join(vault, "ngz.yaml"));
    await expect(scanVault(vault)).rejects.toMatchObject({ code: "VAULT_NOT_FOUND" });
  });

  it("works on a vault with no projects or entries folders", async () => {
    await rm(join(vault, "entries"), { recursive: true });
    await rm(join(vault, "projects"), { recursive: true });
    const scan = await scanVault(vault);
    expect(scan).toMatchObject({ projects: [], entries: [], problems: [] });
  });

  it("skips hidden files and folders, non-Markdown files and .trash", async () => {
    await write(".trash/entries/2026/12/old.md", entry(ID, ["type: nope"]));
    await write("entries/.sync/conflict.md", "not frontmatter");
    await write("entries/2026/12/.hidden.md", "not frontmatter");
    await write("entries/2026/12/photo.png", "png");
    await write("projects/sub/nested.md", "not frontmatter");
    const scan = await scanVault(vault);
    expect(scan.problems).toEqual([]);
    expect(scan.entries).toHaveLength(8);
  });

  it("reads entries with Arabic file names", async () => {
    await write("entries/2026/12/ملاحظة.md", entry(ID));
    const scan = await scanVault(vault);
    expect(scan.entries.map((e) => e.path)).toContain("entries/2026/12/ملاحظة.md");
  });
});

describe("files NGZ cannot use", () => {
  it("leaves them out and lists them", async () => {
    await write("entries/2026/12/broken.md", "---\nv: [\n---\n");
    await write("projects/plain.md", "no frontmatter");
    const scan = await scanVault(vault);
    expect(scan.problems.map((p) => [p.path, p.code])).toEqual([
      ["entries/2026/12/broken.md", "YAML_INVALID"],
      ["projects/plain.md", "FRONTMATTER_MISSING"],
    ]);
    expect(scan.problems.every(isUnusableFile)).toBe(true);
    expect(scan.entries).toHaveLength(8);
    expect(scan.projects).toHaveLength(2);
  });

  it("skips type checks when types.yaml is unusable, rather than flag every entry", async () => {
    await write("types.yaml", "- {key: [\n");
    const scan = await scanVault(vault);
    expect(scan.types).toBeNull();
    expect(scan.problems.map((p) => p.code)).toEqual(["YAML_INVALID"]);
    expect(scan.entries).toHaveLength(8);
  });

  it("skips person checks when people.yaml is unusable", async () => {
    await write("people.yaml", "- {handle: Sara, name: S}\n");
    const scan = await scanVault(vault);
    expect(scan.people).toBeNull();
    expect(scan.problems.map((p) => [p.path, p.code])).toEqual([["people.yaml", "SCHEMA_INVALID"]]);
  });

  it("treats a missing people.yaml as no people", async () => {
    await rm(join(vault, "people.yaml"));
    const scan = await scanVault(vault);
    expect(scan.problems.length).toBeGreaterThan(0);
    expect(new Set(scan.problems.map((p) => p.code))).toEqual(new Set(["PERSON_UNKNOWN"]));
  });

  it("lists a vault config from a newer NGZ", async () => {
    await edit("ngz.yaml", /^format: 2$/m, "format: 3");
    const scan = await scanVault(vault);
    expect(scan.config).toBeNull();
    expect(scan.problems.map((p) => p.code)).toEqual(["VERSION_TOO_NEW"]);
  });
});

describe("checks across files: the file is kept and flagged (ADR-0007)", () => {
  async function flagged(path: string) {
    const scan = await scanVault(vault);
    expect(scan.problems.some(isUnusableFile)).toBe(false);
    expect(scan.entries.map((e) => e.path).concat(scan.projects.map((p) => p.path))).toContain(
      path,
    );
    return scan.problems.map((p) => [p.path, p.code, p.message]);
  }

  it("TYPE_UNKNOWN", async () => {
    await edit(blockerPath, "type: blocker", "type: hurdle");
    expect(await flagged(blockerPath)).toEqual([
      [blockerPath, "TYPE_UNKNOWN", 'type: "hurdle" is not in types.yaml'],
    ]);
  });

  it("accepts system types without a types.yaml line", async () => {
    const scan = await scanVault(vault);
    expect(scan.entries.map((e) => e.data.type)).toEqual(
      expect.arrayContaining(["status", "resolution"]),
    );
    expect(scan.problems).toEqual([]);
  });

  it("PROJECT_MISSING", async () => {
    await edit(blockerPath, "project: atlas", "project: atlass");
    expect(await flagged(blockerPath)).toEqual([
      [blockerPath, "PROJECT_MISSING", "project: no file projects/atlass.md"],
    ]);
  });

  it("PROJECT_MISSING when the project file is unusable", async () => {
    await write("projects/atlas.md", "no frontmatter");
    const scan = await scanVault(vault);
    const missing = scan.problems.filter((p) => p.code === "PROJECT_MISSING");
    expect(missing).toHaveLength(6);
  });

  it("PERSON_UNKNOWN in people, entry owner and project owner", async () => {
    await edit(blockerPath, "people: [sara]", "people: [sara, layla]");
    await edit(actionPath, "owner: omar", "owner: omer");
    await edit("projects/harbor.md", /^name: .*$/m, "$&\nowner: noor");
    const problems = (await flagged(blockerPath)).filter((p) => p[1] === "PERSON_UNKNOWN");
    expect(problems).toEqual([
      [actionPath, "PERSON_UNKNOWN", 'owner: "omer" is not in people.yaml'],
      [blockerPath, "PERSON_UNKNOWN", 'people.1: "layla" is not in people.yaml'],
      ["projects/harbor.md", "PERSON_UNKNOWN", 'owner: "noor" is not in people.yaml'],
    ]);
  });

  it("FIELD_NOT_ALLOWED for owner or due on a type without them", async () => {
    await edit(blockerPath, "source: typed", "owner: sara\ndue: 2026-12-10\nsource: typed");
    expect(await flagged(blockerPath)).toEqual([
      [blockerPath, "FIELD_NOT_ALLOWED", 'owner: type "blocker" does not use owner'],
      [blockerPath, "FIELD_NOT_ALLOWED", 'due: type "blocker" does not use due'],
    ]);
  });

  it("FIELD_NOT_ALLOWED on system types", async () => {
    await write(
      "entries/2026/12/s.md",
      entry(ID, ["owner: sara"]).replace("type: note", "type: status\nstatus: on-track"),
    );
    const scan = await scanVault(vault);
    expect(scan.problems.map((p) => p.code)).toEqual(["FIELD_NOT_ALLOWED"]);
  });

  it("SLUG_MISMATCH", async () => {
    await edit("projects/harbor.md", "slug: harbor", "slug: harbour");
    expect(await flagged("projects/harbor.md")).toEqual([
      [
        "projects/harbor.md",
        "SLUG_MISMATCH",
        'slug: "harbour" differs from the file name "harbor"',
      ],
    ]);
  });

  it("DUPLICATE_ID lists every copy and keeps them all", async () => {
    const text = await readFile(join(vault, blockerPath), "utf8");
    const copy1 = "entries/2026/12/2026-12-02T1420_blocker_01JE8ZK3QF (conflict).md";
    const copy2 = "entries/2026/11/elsewhere.md";
    await write(copy1, text);
    await write(copy2, text);
    const scan = await scanVault(vault);
    const dupes = scan.problems.filter((p) => p.code === "DUPLICATE_ID");
    // A space sorts before a dot, so the conflict copy comes before the original.
    expect(dupes.map((p) => p.path)).toEqual([copy2, copy1, blockerPath]);
    expect(dupes[2]?.message).toBe(
      `id: 01JE8ZK3QF7Y2M4N6P8R0T2V4W is also used by ${copy2}, ${copy1}`,
    );
    expect(scan.entries).toHaveLength(10);
    expect(await readFile(join(vault, copy1), "utf8")).toBe(text);
  });
});
