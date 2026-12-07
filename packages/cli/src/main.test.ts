import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { readEntry, VaultIndex } from "@ngz/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EXIT, type Io } from "./io.js";
import { run } from "./main.js";

const EXAMPLE = resolve(import.meta.dirname, "../../../examples/vault");
/** Thursday 3 December 2026, 10:14 local time. */
const NOW = new Date(2026, 11, 3, 10, 14, 30);

let tmp: string;

beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), "ngz-cli-"));
});

afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

interface Ran {
  code: number;
  out: string;
  err: string;
}

async function ngz(
  argv: string[],
  options: { cwd?: string; env?: Record<string, string> } = {},
): Promise<Ran> {
  const out: string[] = [];
  const err: string[] = [];
  const io: Io = {
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    cwd: options.cwd ?? tmp,
    env: options.env ?? {},
    now: () => NOW,
    platform: "linux",
    home: join(tmp, "home"),
    // ngz capture has its own tests; no other command starts a program.
    launch: async () => expect.fail("no program should be started"),
  };
  const code = await run(argv, io);
  return { code, out: out.join("\n"), err: err.join("\n") };
}

/** A copy of examples/vault (projects atlas and harbor, people sara and omar). */
async function exampleVault(): Promise<string> {
  const vault = join(tmp, "vault");
  await cp(EXAMPLE, vault, { recursive: true });
  return vault;
}

async function entryFiles(vault: string): Promise<string[]> {
  const files = await readdir(join(vault, "entries"), { recursive: true });
  return files
    .filter((f) => f.endsWith(".md"))
    .map((f) => `entries/${f.replaceAll("\\", "/")}`)
    .sort();
}

/** Runs `ngz add` and returns the one entry file it created. */
async function addOne(vault: string, text: string) {
  const before = new Set(await entryFiles(vault));
  const ran = await ngz(["add", text], { cwd: vault });
  const created = (await entryFiles(vault)).filter((f) => !before.has(f));
  expect(created).toHaveLength(1);
  const read = await readEntry(vault, created[0] as string);
  if (!read.ok) throw new Error(read.problem.message);
  return { ran, file: read.file };
}

describe("ngz", () => {
  it("prints the usage for --help, and to stderr with exit 2 when no command is given", async () => {
    const help = await ngz(["--help"]);
    expect(help.code).toBe(EXIT.ok);
    expect(help.out).toContain("ngz add '<text>'");
    const none = await ngz([]);
    expect(none.code).toBe(EXIT.usage);
    expect(none.err).toContain("Usage:");
  });

  it("exits 2 on an unknown command or option", async () => {
    expect((await ngz(["bogus"])).code).toBe(EXIT.usage);
    const option = await ngz(["reindex", "--nope"]);
    expect(option.code).toBe(EXIT.usage);
    expect(option.err).toContain("--nope");
  });
});

describe("ngz init", () => {
  it("makes the working folder a vault, or the folder given", async () => {
    const here = await ngz(["init"]);
    expect(here.code).toBe(EXIT.ok);
    expect(here.out).toContain(`Created a vault in ${tmp}`);
    expect(await readFile(join(tmp, "ngz.yaml"), "utf8")).toContain("format: 2");

    const there = await ngz(["init", "inner"]);
    expect(there.code).toBe(EXIT.ok);
    expect(await readFile(join(tmp, "inner", "types.yaml"), "utf8")).toContain("key: blocker");
  });

  it("refuses an existing vault with exit 1", async () => {
    await ngz(["init"]);
    const again = await ngz(["init"]);
    expect(again.code).toBe(EXIT.failed);
    expect(again.err).toContain("VAULT_FILE_EXISTS");
  });

  it("refuses both a folder and --vault", async () => {
    expect((await ngz(["init", "a", "--vault", "b"])).code).toBe(EXIT.usage);
  });
});

describe("finding the vault", () => {
  it("walks up from the working folder to the nearest ngz.yaml", async () => {
    const vault = await exampleVault();
    const deep = join(vault, "entries", "2026");
    expect((await ngz(["reindex"], { cwd: deep })).code).toBe(EXIT.ok);
  });

  it("uses --vault first, then NGZ_VAULT", async () => {
    const vault = await exampleVault();
    const env = { NGZ_VAULT: join(tmp, "nowhere") };
    expect((await ngz(["reindex", "--vault", relative(tmp, vault)], { env })).code).toBe(EXIT.ok);
    const fromEnv = await ngz(["reindex"], { env });
    expect(fromEnv.code).toBe(EXIT.failed);
    expect(fromEnv.err).toContain("(from NGZ_VAULT) is not a vault");
    expect((await ngz(["reindex"], { env: { NGZ_VAULT: vault } })).code).toBe(EXIT.ok);
  });

  it("says how to make one when there is none", async () => {
    const ran = await ngz(["add", "hello"], { cwd: tmp, env: { NGZ_VAULT: tmp } });
    expect(ran.code).toBe(EXIT.failed);
    expect(ran.err).toContain("VAULT_NOT_FOUND");
  });
});

describe("ngz add", () => {
  it("saves what the tokens say, with the tokens taken out of the text", async () => {
    const vault = await exampleVault();
    const { ran, file } = await addOne(vault, "#atlas !b risk review redone @sara +legal");
    expect(ran.code).toBe(EXIT.ok);
    expect(ran.out).toContain("Saved blocker in atlas · @sara · +legal");
    expect(file.path).toMatch(/^entries\/2026\/12\/2026-12-03T1014_blocker_[0-9A-Z]{10}\.md$/);
    expect(file.data).toMatchObject({
      type: "blocker",
      project: "atlas",
      people: ["sara"],
      tags: ["legal"],
      source: "cli",
      parse: { by: "tokens", reviewed: true },
    });
    expect(file.data.occurred).toBe(file.data.created);
    expect(file.data.created).toMatch(/^2026-12-03T10:14:30[+-]\d\d:\d\d$/);
    expect(file.body).toBe("risk review redone @sara\n");
  });

  it("joins words given without quotes", async () => {
    const vault = await exampleVault();
    const before = await entryFiles(vault);
    expect((await ngz(["add", "!u", "shipped", "it"], { cwd: vault })).code).toBe(EXIT.ok);
    const [path] = (await entryFiles(vault)).filter((f) => !before.includes(f));
    const read = await readEntry(vault, path as string);
    expect(read.ok && read.file.body).toBe("shipped it\n");
  });

  it("uses the rules, and saves a note in the Inbox when nothing names a type or project", async () => {
    const vault = await exampleVault();
    const { ran, file } = await addOne(vault, "met the harbour team yesterday");
    expect(ran.code).toBe(EXIT.ok);
    expect(file.data.type).toBe("note");
    expect(file.data.project).toBeUndefined();
    expect(file.data.occurred).toMatch(/^2026-12-02T10:14:30/);
    expect(file.data.parse).toEqual({ by: "rules", reviewed: false });
    expect(ran.out).toContain("note in the Inbox");
    expect(ran.out).toContain("Did you mean #harbor? Not applied.");
    expect(ran.out).toContain("saved as note");
  });

  it("saves Arabic text and keeps an unknown #name in it", async () => {
    const vault = await exampleVault();
    const { ran, file } = await addOne(vault, "!d #nope تقرر تأجيل الإطلاق ^أمس");
    expect(ran.code).toBe(EXIT.ok);
    expect(file.data.type).toBe("decision");
    expect(file.data.occurred).toMatch(/^2026-12-02T10:14/);
    expect(file.body).toBe("#nope تقرر تأجيل الإطلاق\n");
    expect(ran.out).toContain("#nope names no project");
  });

  it("sets owner and due on an action", async () => {
    const vault = await exampleVault();
    const { file } = await addOne(vault, "!a send the contract @omar due:next week #harbor");
    expect(file.data).toMatchObject({ type: "action", owner: "omar", due: "2026-12-12" });
  });

  it.each([
    ["!u kickoff done due:fri", "update has no due date"],
    ["kickoff done due:fri", "no type given"],
  ])("keeps due: in the text of %s, says why, and doctor finds nothing", async (line, why) => {
    const vault = await exampleVault();
    const { ran, file } = await addOne(vault, line);
    expect(file.data.due).toBeUndefined();
    expect(file.body).toBe("kickoff done due:fri\n");
    expect(ran.out).toContain(`due:fri stays in the text: ${why}, use !a (action) or !w (waiting)`);
    expect((await ngz(["doctor"], { cwd: vault })).code).toBe(EXIT.ok);
  });

  it("adds a new @person to people.yaml", async () => {
    const vault = await exampleVault();
    const { ran, file } = await addOne(vault, "!n lunch with @lina");
    expect(file.data.people).toEqual(["lina"]);
    expect(ran.out).toContain("Added @lina to people.yaml");
    expect(await readFile(join(vault, "people.yaml"), "utf8")).toMatch(
      /\n- \{handle: lina, name: lina\}\n$/,
    );
  });

  it("updates the index, so a search finds the new entry", async () => {
    const vault = await exampleVault();
    expect((await ngz(["reindex"], { cwd: vault })).code).toBe(EXIT.ok);
    const { file } = await addOne(vault, "!n zanzibar shipment");
    const index = VaultIndex.open(vault);
    try {
      expect(index.search("zanzibar").map((h) => h.path)).toEqual([file.path]);
    } finally {
      index.close();
    }
  });

  it("builds the index when there is none yet", async () => {
    const vault = await exampleVault();
    await addOne(vault, "!n first ever");
    const index = VaultIndex.open(vault);
    try {
      expect(index.fresh).toBe(false);
      expect(index.search("first").length).toBe(1);
    } finally {
      index.close();
    }
  });

  it("writes nothing when ngz.yaml is newer than this build", async () => {
    const vault = await exampleVault();
    await writeFile(join(vault, "ngz.yaml"), "format: 3\n");
    const before = await entryFiles(vault);
    const ran = await ngz(["add", "!n hello"], { cwd: vault });
    expect(ran.code).toBe(EXIT.failed);
    expect(ran.err).toContain("nothing was saved");
    expect(await entryFiles(vault)).toEqual(before);
  });

  it("writes nothing when types.yaml is broken", async () => {
    const vault = await exampleVault();
    await writeFile(join(vault, "types.yaml"), "- {key: [\n");
    const before = await entryFiles(vault);
    expect((await ngz(["add", "!n hello"], { cwd: vault })).code).toBe(EXIT.failed);
    expect(await entryFiles(vault)).toEqual(before);
  });

  it("saves the entry when people.yaml is broken, warns, and leaves the file alone", async () => {
    const vault = await exampleVault();
    await writeFile(join(vault, "people.yaml"), "- {handle: [\n");
    const { ran, file } = await addOne(vault, "!n call @sara");
    expect(file.data.people).toEqual(["sara"]);
    expect(ran.code).toBe(EXIT.failed);
    expect(ran.err).toContain("people.yaml was not updated");
    expect(await readFile(join(vault, "people.yaml"), "utf8")).toBe("- {handle: [\n");
  });

  it("refuses empty text", async () => {
    const vault = await exampleVault();
    expect((await ngz(["add", "  "], { cwd: vault })).code).toBe(EXIT.usage);
  });

  it("words every hint as before the capture code moved to the parser", async () => {
    const vault = await exampleVault();
    const { ran } = await addOne(vault, "!zz hi ^blorp due:fri due:mon");
    expect(ran.out.split("\n").slice(2)).toEqual([
      "  !zz names no type; it stays in the text",
      "  ^blorp is not a date I can read; it stays in the text",
      "  due:fri stays in the text: no type given, use !a (action) or !w (waiting)",
      "  due:mon stays in the text: no type given, use !a (action) or !w (waiting)",
      "  No type given; saved as note. Add !x next time to choose one.",
    ]);
  });
});

describe("ngz reindex", () => {
  it("rebuilds the index and prints what it found", async () => {
    const vault = await exampleVault();
    await mkdir(join(vault, ".ngz"), { recursive: true });
    await writeFile(join(vault, ".ngz", "index.sqlite"), "not a database");
    const ran = await ngz(["reindex"], { cwd: vault });
    expect(ran.code).toBe(EXIT.ok);
    expect(ran.out).toMatch(/^Indexed \d+ entries and 2 projects in \d+ ms/);
  });

  it("takes no arguments", async () => {
    const vault = await exampleVault();
    expect((await ngz(["reindex", "now"], { cwd: vault })).code).toBe(EXIT.usage);
  });
});

describe("ngz ls", () => {
  it("lists every entry newest first, the Inbox included", async () => {
    const vault = await exampleVault();
    const ran = await ngz(["ls"], { cwd: vault });
    expect(ran.code).toBe(EXIT.ok);
    const lines = ran.out.split("\n");
    const times = lines.map((l) => l.slice(0, 16));
    expect(times).toEqual([...times].sort().reverse());
    expect(ran.out).toContain("(inbox)");
    expect(ran.out).toMatch(/2026-12-02 14:20 {2}blocker +atlas +Payment provider/);
  });

  it("narrows to one project by slug, alias or #name", async () => {
    const vault = await exampleVault();
    for (const name of ["harbor", "#harbor"]) {
      const ran = await ngz(["ls", "--project", name], { cwd: vault });
      expect(ran.code).toBe(EXIT.ok);
      expect(ran.out.split("\n").every((l) => l.includes(" harbor "))).toBe(true);
    }
    const unknown = await ngz(["ls", "--project", "nowhere"], { cwd: vault });
    expect(unknown.code).toBe(EXIT.usage);
    expect(unknown.err).toContain("projects: atlas, harbor");
  });

  it("lists open loops oldest first with --open", async () => {
    const vault = await exampleVault();
    await addOne(vault, "#atlas !a send the contract @omar due:2026-12-10");
    const ran = await ngz(["ls", "--open", "--project", "atlas"], { cwd: vault });
    expect(ran.code).toBe(EXIT.ok);
    const last = ran.out.split("\n").at(-1) ?? "";
    expect(last).toMatch(/action +atlas +send the contract @omar · due 2026-12-10/);
    expect(ran.out).not.toMatch(/ decision /);
  });

  it("shows a file edited by hand without a reindex", async () => {
    const vault = await exampleVault();
    await ngz(["ls"], { cwd: vault });
    const { file } = await addOne(vault, "!n first wording");
    const abs = join(vault, file.path);
    await writeFile(abs, (await readFile(abs, "utf8")).replace("first wording", "edited by hand"));
    const ran = await ngz(["ls"], { cwd: vault });
    expect(ran.out).toContain("edited by hand");
    expect(ran.out).not.toContain("first wording");
  });

  it("shows Arabic text as typed, and says when there is nothing", async () => {
    const vault = await exampleVault();
    await addOne(vault, "!n اجتماع مع المورد غداً");
    expect((await ngz(["ls"], { cwd: vault })).out).toContain("اجتماع مع المورد");
    await rm(join(vault, "entries"), { recursive: true });
    expect((await ngz(["ls"], { cwd: vault })).out).toBe("No entries.");
  });

  it("refuses arguments, and --open on another command", async () => {
    const vault = await exampleVault();
    expect((await ngz(["ls", "atlas"], { cwd: vault })).code).toBe(EXIT.usage);
    expect((await ngz(["reindex", "--open"], { cwd: vault })).code).toBe(EXIT.usage);
  });
});

describe("ngz doctor", () => {
  it("says so and exits 0 when the vault has no Problems", async () => {
    const vault = await exampleVault();
    const ran = await ngz(["doctor"], { cwd: vault });
    expect(ran.code).toBe(EXIT.ok);
    expect(ran.out).toMatch(/^No problems\. Checked \d+ entries and 2 projects\.$/);
  });

  it("lists each Problem under its file and exits 1, then the index has them too", async () => {
    const vault = await exampleVault();
    await mkdir(join(vault, "entries", "2026", "10"), { recursive: true });
    await writeFile(join(vault, "entries", "2026", "10", "broken.md"), "no frontmatter\n");
    const { file } = await addOne(vault, "#atlas !n call @sara");
    const abs = join(vault, file.path);
    await writeFile(
      abs,
      (await readFile(abs, "utf8")).replace("project: atlas", "project: nowhere"),
    );

    const ran = await ngz(["doctor"], { cwd: vault });
    expect(ran.code).toBe(EXIT.failed);
    expect(ran.out).toContain("entries/2026/10/broken.md\n  ");
    expect(ran.out).toContain(`${file.path}\n  PROJECT_MISSING: `);
    expect(ran.out).toMatch(/2 problems in 2 files\. Checked \d+ entries and 2 projects\.$/);

    const index = VaultIndex.open(vault);
    try {
      expect(index.problems().map((p) => p.path)).toEqual(
        expect.arrayContaining(["entries/2026/10/broken.md", file.path]),
      );
    } finally {
      index.close();
    }
  });

  it("takes no arguments", async () => {
    const vault = await exampleVault();
    expect((await ngz(["doctor", "now"], { cwd: vault })).code).toBe(EXIT.usage);
  });
});

describe("ngz project add", () => {
  it("adds a project with a name and aliases in any script, and #name then finds it", async () => {
    const vault = await exampleVault();
    const ran = await ngz(
      ["project", "add", "kite", "Kite", "launch", "--alias", "طائرة", "--alias", "kites"],
      { cwd: vault },
    );
    expect(ran.code).toBe(EXIT.ok);
    expect(ran.out).toContain("Added project kite: Kite launch");
    expect(await readFile(join(vault, "projects", "kite.md"), "utf8")).toBe(
      "---\nv: 2\nslug: kite\nname: Kite launch\naliases: [طائرة, kites]\n---\n",
    );
    const { file } = await addOne(vault, "#طائرة !d fly on Friday");
    expect(file.data.project).toBe("kite");
    expect((await ngz(["ls", "--project", "kites"], { cwd: vault })).out).toContain(
      "fly on Friday",
    );
  });

  it("writes v: 1 in a vault still at format 1", async () => {
    const vault = await exampleVault();
    await writeFile(join(vault, "ngz.yaml"), "format: 1\n");
    expect((await ngz(["project", "add", "kite"], { cwd: vault })).code).toBe(EXIT.ok);
    expect(await readFile(join(vault, "projects", "kite.md"), "utf8")).toContain("v: 1\n");
  });

  it("uses the slug as the name when none is given, and notes a name another project has", async () => {
    const vault = await exampleVault();
    const ran = await ngz(["project", "add", "#checkout"], { cwd: vault });
    expect(ran.code).toBe(EXIT.ok);
    expect(await readFile(join(vault, "projects", "checkout.md"), "utf8")).toContain(
      "name: checkout\n",
    );
    expect(ran.out).toContain(`note: "checkout" also names atlas`);
  });

  it("refuses a taken slug with exit 1, and a bad slug or missing arguments with exit 2", async () => {
    const vault = await exampleVault();
    const taken = await ngz(["project", "add", "atlas"], { cwd: vault });
    expect(taken.code).toBe(EXIT.failed);
    expect(taken.err).toContain("VAULT_FILE_EXISTS");
    expect((await ngz(["project", "add", "Kite"], { cwd: vault })).code).toBe(EXIT.usage);
    expect((await ngz(["project", "add"], { cwd: vault })).code).toBe(EXIT.usage);
    expect((await ngz(["project"], { cwd: vault })).code).toBe(EXIT.usage);
    expect((await ngz(["project", "drop", "atlas"], { cwd: vault })).code).toBe(EXIT.usage);
    expect((await ngz(["ls", "--alias", "x"], { cwd: vault })).code).toBe(EXIT.usage);
    expect((await ngz(["project", "rename", "a", "b", "--alias", "x"], { cwd: vault })).code).toBe(
      EXIT.usage,
    );
  });
});

describe("ngz project rename", () => {
  it("renames the project in its file and every entry, and ls finds it by both slugs", async () => {
    const vault = await exampleVault();
    const before = await ngz(["ls", "--project", "atlas"], { cwd: vault });
    const ran = await ngz(["project", "rename", "atlas", "orion"], { cwd: vault });
    expect(ran.code).toBe(EXIT.ok);
    expect(ran.out).toContain("Renamed project atlas to orion");
    expect(ran.out).toContain("6 entries changed");
    expect(ran.out).toContain(".trash/projects/atlas.md");
    expect(ran.out).toMatch(/\.ngz\/renames\/\d{8}T\d{6}_atlas_orion\.json/);

    const after = await ngz(["ls", "--project", "orion"], { cwd: vault });
    expect(after.out).toBe(before.out.replaceAll(" atlas ", " orion "));
    expect((await ngz(["ls", "--project", "atlas"], { cwd: vault })).out).toBe(after.out);
    expect((await ngz(["doctor"], { cwd: vault })).code).toBe(EXIT.ok);
  });

  it("says when it changed other projects' related lists", async () => {
    const vault = await exampleVault(); // atlas lists harbor as related
    const ran = await ngz(["project", "rename", "harbor", "port"], { cwd: vault });
    expect(ran.code).toBe(EXIT.ok);
    expect(ran.out).toContain("  related lists changed in 1 other project");
    expect(await readFile(join(vault, "projects", "atlas.md"), "utf8")).toContain(
      "related: [port]\n",
    );
  });

  it("refuses, changing nothing, when an entry that names the project does not parse", async () => {
    const vault = await exampleVault();
    await mkdir(join(vault, "entries", "2026", "10"), { recursive: true });
    const broken = "entries/2026/10/broken.md";
    await writeFile(join(vault, broken), "---\nproject: atlas\ntype: [x\n---\n");
    const ran = await ngz(["project", "rename", "atlas", "orion"], { cwd: vault });
    expect(ran.code).toBe(EXIT.failed);
    expect(ran.err).toContain(broken);
    expect(ran.err).toContain("nothing was changed");
    expect(await readFile(join(vault, "projects", "atlas.md"), "utf8")).toContain("slug: atlas");
  });

  it("needs exactly two slugs", async () => {
    const vault = await exampleVault();
    expect((await ngz(["project", "rename", "atlas"], { cwd: vault })).code).toBe(EXIT.usage);
    expect((await ngz(["project", "rename", "atlas", "Or ion"], { cwd: vault })).code).toBe(
      EXIT.usage,
    );
    const missing = await ngz(["project", "rename", "nope", "orion"], { cwd: vault });
    expect(missing.code).toBe(EXIT.failed);
    expect(missing.err).toContain(`there is no project "nope"`);
  });
});

describe("ngz migrate", () => {
  /** The example vault as format 1 left it: ngz.yaml at 1, harbor at v: 1, atlas at v: 2. */
  async function formatOneVault(): Promise<string> {
    const vault = await exampleVault();
    await writeFile(join(vault, "ngz.yaml"), "format: 1 # mine\n");
    await writeFile(
      join(vault, "projects", "harbor.md"),
      "---\nv: 1\nslug: harbor\nname: H\n---\n",
    );
    return vault;
  }

  it("only says what would change without --yes", async () => {
    const vault = await formatOneVault();
    const ran = await ngz(["migrate"], { cwd: vault });
    expect(ran.code).toBe(EXIT.ok);
    expect(ran.out).toContain("ngz migrate --yes will upgrade the vault from format 1 to 2:");
    expect(ran.out).toContain("  projects/harbor.md: v: 2");
    expect(ran.out).not.toContain("projects/atlas.md");
    expect(await readFile(join(vault, "ngz.yaml"), "utf8")).toBe("format: 1 # mine\n");
  });

  it("upgrades with --yes, says where the copies are, and then has nothing to do", async () => {
    const vault = await formatOneVault();
    const ran = await ngz(["migrate", "--yes"], { cwd: vault });
    expect(ran.code).toBe(EXIT.ok);
    expect(ran.out).toContain("Upgraded the vault to format 2");
    expect(ran.out).toContain("  1 project file changed");
    expect(ran.out).toContain("  copies of the files as they were: .ngz/backup/");
    expect(await readFile(join(vault, "ngz.yaml"), "utf8")).toBe("format: 2 # mine\n");
    const again = await ngz(["migrate", "--yes"], { cwd: vault });
    expect(again.out).toBe("The vault is format 2, the newest; nothing to do");
  });

  it("lists a project file it leaves alone because it does not parse", async () => {
    const vault = await formatOneVault();
    await writeFile(join(vault, "projects", "kite.md"), "---\nv: 1\nname: [x\n---\n");
    const ran = await ngz(["migrate", "--yes"], { cwd: vault });
    expect(ran.code).toBe(EXIT.ok);
    expect(ran.out).toContain("Left as they are, since they do not parse (ngz doctor shows why):");
    expect(ran.out).toContain("  projects/kite.md");
  });

  it("refuses a vault from a newer NGZ with exit 1, and extra words or a stray --yes with exit 2", async () => {
    const vault = await exampleVault();
    await writeFile(join(vault, "ngz.yaml"), "format: 3\n");
    const ran = await ngz(["migrate", "--yes"], { cwd: vault });
    expect(ran.code).toBe(EXIT.failed);
    expect(ran.err).toContain("VAULT_FILE_INVALID");
    expect((await ngz(["migrate", "now"], { cwd: vault })).code).toBe(EXIT.usage);
    expect((await ngz(["ls", "--yes"], { cwd: vault })).code).toBe(EXIT.usage);
  });
});
