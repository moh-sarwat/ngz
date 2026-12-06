// Runs the vault service on a temp copy of examples/vault, with plain Node (no Electron).
// Every service is closed before its folder is removed: Windows will not delete an open file.
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiCalls } from "@ngz/contracts";
import { VaultIndex } from "@ngz/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VaultService } from "./vault-service.js";

const example = join(import.meta.dirname, "../../../../examples/vault");
const now = new Date(2026, 11, 3, 10, 14, 30);
const waitFor = (check: () => void) => vi.waitFor(check, { timeout: 5000, interval: 25 });

let vault: string;
let service: VaultService | undefined;
let changes: string[][];
let log: ReturnType<typeof vi.fn<(message: string, error: unknown) => void>>;

async function open(): Promise<VaultService> {
  service = await VaultService.open({
    vault,
    settleMs: 30,
    onChanged: (paths) => changes.push(paths),
    log,
  });
  return service;
}

const changed = () => changes.flat();

/**
 * Opens the service and waits until its watcher is reporting: on macOS a watcher can miss
 * changes made in its first moments. The probe file is not indexed, so it changes nothing.
 */
async function openWatching(): Promise<VaultService> {
  const svc = await open();
  await writeFile(join(vault, "probe.txt"), "probe");
  await waitFor(() => expect(changed()).toContain("probe.txt"));
  return svc;
}

/** Searches the index the way another reader would, after the service has written it. */
function search(query: string): string[] {
  const index = VaultIndex.open(vault);
  try {
    return index.search(query).map((h) => h.path);
  } finally {
    index.close();
  }
}

beforeEach(async () => {
  vault = await mkdtemp(join(tmpdir(), "ngz-service-"));
  await cp(example, vault, { recursive: true });
  changes = [];
  log = vi.fn<(message: string, error: unknown) => void>();
});

afterEach(async () => {
  await service?.close();
  service = undefined;
  await rm(vault, { recursive: true, force: true });
});

// Tests here wait on the file watcher, up to 5 s each time (waitFor). A slow macOS runner can
// need several such waits in one test, so the test gets more than their sum.
describe("VaultService", { timeout: 20_000 }, () => {
  it("builds the index on open when there is none", async () => {
    await open();
    expect(search("provider").length).toBeGreaterThan(0);
  });

  it("catches up on files changed while it was closed", async () => {
    await (await open()).close();
    service = undefined;
    await writeFile(
      join(vault, "entries/2026/12/2026-12-03T0900_note_01JEAAAAAA.md"),
      "---\nv: 1\nid: 01JEAAAAAA0000000000000000\ntype: note\noccurred: 2026-12-03T09:00:00+02:00\ncreated: 2026-12-03T09:00:00+02:00\nsource: typed\n---\nquokka sighting\n",
    );
    await open();
    expect(search("quokka")).toHaveLength(1);
  });

  it("saves a typed line, indexes it before returning, and reports it", async () => {
    const result = await (await open()).capture("#atlas !n zanzibar shipment @lina", now);
    expect(apiCalls["entry.capture"].output.safeParse(result).success).toBe(true);
    expect(result.entry).toMatchObject({ type: "note", project: "atlas", source: "typed" });
    expect(result.peopleAdded).toEqual(["lina"]);
    expect(result.warnings).toEqual([]);
    expect(await readFile(join(vault, result.path), "utf8")).toContain("zanzibar shipment");
    expect(search("zanzibar")).toEqual([result.path]);
    expect(changes[0]).toEqual([result.path]);
  });

  it("adds a project that the very next save finds by #slug", async () => {
    const svc = await open();
    const added = await svc.addProject({ slug: "kestrel", name: "مشروع كسترل", aliases: ["k"] });
    expect(apiCalls["project.add"].output.safeParse(added).success).toBe(true);
    expect(added).toMatchObject({ path: "projects/kestrel.md", project: { slug: "kestrel" } });
    expect(await readFile(join(vault, added.path), "utf8")).toContain("name: مشروع كسترل");
    expect(changes).toContainEqual([added.path]);
    const saved = await svc.capture("#kestrel !n first light", now);
    expect(saved.entry.project).toBe("kestrel");
    expect(saved.hints).toEqual([]);
  });

  it("previews a line without saving, and offers a new project until it exists", async () => {
    const svc = await open();
    const before = await svc.preview("#كسترل !d go ahead", now);
    expect(apiCalls["entry.preview"].output.safeParse(before).success).toBe(true);
    expect(before.newProject).toBe("كسترل");
    expect(before.type).toMatchObject({ key: "decision", labelAr: "قرار" });
    expect(changes).toEqual([]);
    // "Create project X?" with a slug typed: the Arabic name now finds the project.
    await svc.addProject({ slug: "kestrel", name: "كسترل" });
    const after = svc.preview("#كسترل !d go ahead", now);
    expect(after.project).toEqual({ slug: "kestrel", name: "كسترل", by: "tokens" });
    expect(after.newProject).toBeUndefined();
  });

  it("refuses a project whose slug is taken, leaving its file alone", async () => {
    const svc = await open();
    const before = await readFile(join(vault, "projects/atlas.md"), "utf8");
    await expect(svc.addProject({ slug: "atlas", name: "Other" })).rejects.toMatchObject({
      code: "VAULT_FILE_EXISTS",
    });
    expect(await readFile(join(vault, "projects/atlas.md"), "utf8")).toBe(before);
  });

  it("indexes a file written by another program and tells the UI", async () => {
    await openWatching();
    const path = "entries/2026/12/2026-12-03T1100_note_01JEBBBBBB.md";
    await writeFile(
      join(vault, path),
      "---\nv: 1\nid: 01JEBBBBBB0000000000000000\ntype: note\noccurred: 2026-12-03T11:00:00+02:00\ncreated: 2026-12-03T11:00:00+02:00\nsource: cli\n---\nplatypus report\n",
    );
    await waitFor(() => expect(changed()).toContain(path));
    expect(search("platypus")).toEqual([path]);
  });

  it("drops a file from the index when it moves to the trash", async () => {
    const saved = await (await openWatching()).capture("!n wombat census", now);
    // Wait for the watcher to see the save (once from capture, once from the watcher). On
    // macOS a file created and moved away within a few milliseconds is one merged event, and
    // the watcher reports nothing for a file it never saw; a person is never that quick.
    await waitFor(() => expect(changed().filter((p) => p === saved.path)).toHaveLength(2));
    await mkdir(join(vault, ".trash/entries"), { recursive: true });
    await rename(join(vault, saved.path), join(vault, ".trash/entries/x.md"));
    await waitFor(() => expect(search("wombat")).toEqual([]));
    expect(changed().some((p) => p.startsWith(".trash"))).toBe(false);
  });

  it("uses a project added from outside on the next save", async () => {
    await openWatching();
    await writeFile(
      join(vault, "projects/kite.md"),
      "---\nv: 1\nslug: kite\nname: Kite\nstatus: active\ncreated: 2026-12-03\n---\n",
    );
    await waitFor(() => expect(changed()).toContain("projects/kite.md"));
    const saved = await service?.capture("#kite !n first flight", now);
    expect(saved?.entry.project).toBe("kite");
  });

  it("reads shortcut remaps from ngz.yaml, and again when it changes", async () => {
    expect((await openWatching()).shortcutRemaps).toEqual({});
    const config = await readFile(join(vault, "ngz.yaml"), "utf8");
    await writeFile(
      join(vault, "ngz.yaml"),
      config.replace("shortcuts: {}", "shortcuts:\n  go.project: G O"),
    );
    await waitFor(() => expect(service?.shortcutRemaps).toEqual({ "go.project": "G O" }));
  });

  it("keeps saving with the last settings when types.yaml breaks", async () => {
    await openWatching();
    await writeFile(join(vault, "types.yaml"), "- {key: [\n");
    await waitFor(() => expect(changed()).toContain("types.yaml"));
    const saved = await service?.capture("!d ship on Monday", now);
    expect(saved?.entry.type).toBe("decision");
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("keeping the last"),
      expect.anything(),
    );
  });

  it("still saves when the index cannot be updated, and says so", async () => {
    const svc = await open();
    // Simulate the index failing after the entry is on disk.
    const update = vi
      .spyOn(VaultIndex.prototype, "update")
      .mockRejectedValueOnce(new Error("disk full"));
    const result = await svc.capture("!n otter", now);
    update.mockRestore();
    expect(await readFile(join(vault, result.path), "utf8")).toContain("otter");
    expect(result.warnings).toEqual([{ code: "INDEX_NOT_UPDATED", message: "disk full" }]);
  });

  it("refuses to open a vault whose types.yaml is broken", async () => {
    await writeFile(join(vault, "types.yaml"), "- {key: [\n");
    await expect(open()).rejects.toMatchObject({ code: "VAULT_FILE_INVALID" });
  });
});

describe("today and editing (M1.7b)", () => {
  // A day with nothing in the example vault.
  const day = new Date(2027, 0, 15, 9, 0, 0);
  const at = (h: number, m = 0) => new Date(2027, 0, 15, h, m, 0);

  it("lists today's entries by project, newest project first, Inbox last", async () => {
    const svc = await open();
    expect(svc.today(day)).toEqual({ groups: [] });
    await svc.capture("!n inbox first", at(9));
    await svc.capture("#atlas !d atlas early", at(10));
    await svc.capture("#harbor !r harbour", at(11));
    await svc.capture("#atlas !n atlas late", at(12));
    await svc.capture("!n yesterday's line", new Date(2027, 0, 14, 12));
    const today = svc.today(at(13));
    expect(apiCalls["entry.today"].output.safeParse(today).success).toBe(true);
    expect(
      today.groups.map((g) => [g.project?.slug ?? null, g.entries.map((e) => e.body.trim())]),
    ).toEqual([
      ["atlas", ["atlas late", "atlas early"]],
      ["harbor", ["harbour"]],
      [null, ["inbox first"]],
    ]);
    expect(today.groups[0]?.project?.name).toBe("Atlas checkout redesign");
    expect(today.groups[1]?.entries[0]?.typeLabel).toEqual({ label: "Risk", labelAr: "مخاطرة" });
  });

  it("lists an entry logged earlier about today", async () => {
    const svc = await open();
    await svc.capture("!n planned visit ^2027-01-15 15:00", new Date(2027, 0, 10, 9));
    expect(svc.today(day).groups[0]?.entries[0]?.body.trim()).toBe("planned visit");
  });

  it("gives the newest entry as text, nothing in a vault without entries", async () => {
    const svc = await open();
    await svc.capture("#atlas !a send the contract @sara", at(9));
    const latest = await svc.latest();
    expect(apiCalls["entry.latest"].output.safeParse(latest).success).toBe(true);
    expect(latest.entry?.text).toBe("send the contract @sara #atlas !action");

    await rm(join(vault, "entries"), { recursive: true, force: true });
    await svc.close();
    const empty = await open();
    await waitFor(async () => expect(await empty.latest()).toEqual({}));
  });

  it("reads any entry by its path as text, and says when it is gone", async () => {
    const svc = await open();
    const first = await svc.capture("#atlas !a send the contract @sara", at(9));
    await svc.capture("!n walrus", at(10));
    const read = await svc.read(first.path);
    expect(apiCalls["entry.read"].output.safeParse(read).success).toBe(true);
    expect(read.entry).toMatchObject({ path: first.path });
    expect(read.entry.text).toBe("send the contract @sara #atlas !action");
    await rm(join(vault, first.path));
    await expect(svc.read(first.path)).rejects.toMatchObject({ code: "VAULT_FILE_NOT_FOUND" });
  });

  it("saves an edit over the same file, indexes it and reports it", async () => {
    const svc = await open();
    const saved = await svc.capture("!n walrus", at(9));
    const latest = await svc.latest();
    if (latest.entry === undefined) throw new Error("no entry");
    changes = [];
    const done = await svc.update({ ...latest.entry, text: "#harbor !n walrus count" }, at(10));
    expect(apiCalls["entry.update"].output.safeParse(done).success).toBe(true);
    expect(done).toMatchObject({ path: saved.path, changed: true });
    expect(done.entry).toMatchObject({ id: saved.entry.id, project: "harbor" });
    expect(search("count")).toEqual([saved.path]);
    expect(changes).toContainEqual([saved.path]);
    expect(svc.today(at(11)).groups.map((g) => g.project?.slug)).toEqual(["harbor"]);
  });

  it("refuses an edit to a file changed since it was read", async () => {
    const svc = await open();
    const saved = await svc.capture("!n walrus", at(9));
    const latest = await svc.latest();
    if (latest.entry === undefined) throw new Error("no entry");
    const path = join(vault, saved.path);
    await writeFile(path, (await readFile(path, "utf8")).replace("walrus", "seal"));
    await expect(svc.update({ ...latest.entry, text: "!n mine" }, at(10))).rejects.toMatchObject({
      code: "VAULT_FILE_CHANGED",
    });
    expect(await readFile(path, "utf8")).toContain("seal");
  });
});

describe("changing entries (M1.8b)", () => {
  const at = (h: number, m = 0) => new Date(2027, 0, 15, h, m, 0);

  it("offers the vault's types and its open projects by name", async () => {
    const svc = await open();
    const choices = svc.choices();
    expect(apiCalls["entry.choices"].output.safeParse(choices).success).toBe(true);
    expect(choices.types.map((t) => t.key)).toEqual([
      "update",
      "blocker",
      "decision",
      "meeting",
      "discussion",
      "objection",
      "risk",
      "action",
      "waiting",
      "note",
    ]);
    expect(choices.types.find((t) => t.key === "action")).toMatchObject({
      letter: "a",
      loop: true,
      due: true,
    });
    expect(choices.projects).toEqual([
      { slug: "atlas", name: "Atlas checkout redesign" },
      { slug: "harbor", name: "Harbor partner integration" },
    ]);
  });

  it("reads a date the way ^ and due: do", async () => {
    const svc = await open();
    expect(svc.readDate({ text: "yesterday", direction: "past" }, at(9))).toEqual({
      date: { date: "2027-01-14" },
    });
    expect(svc.readDate({ text: "nonsense", direction: "future" }, at(9))).toEqual({});
  });

  it("marks open loops in today's list, and a resolved one no longer", async () => {
    const svc = await open();
    const loop = await svc.capture("#harbor !b keys missing", at(9));
    await svc.capture("#harbor !n just a note", at(10));
    const openOf = () =>
      Object.fromEntries(
        svc.today(at(12)).groups.flatMap((g) => g.entries.map((e) => [e.body.trim(), e.open])),
      );
    expect(openOf()).toEqual({ "keys missing": true, "just a note": false });

    const resolved = await svc.resolve({ path: loop.path, text: "keys arrived" }, at(11));
    expect(apiCalls["entry.resolve"].output.safeParse(resolved).success).toBe(true);
    expect(resolved.entry).toMatchObject({ type: "resolution", resolves: loop.entry.id });
    expect(changed()).toContain(resolved.path);
    expect(openOf()).toMatchObject({ "keys missing": false, "keys arrived": false });
    await expect(svc.resolve({ path: loop.path, text: "again" }, at(12))).rejects.toMatchObject({
      code: "VAULT_DATA_INVALID",
    });
  });

  it("changes one field, indexes it and tells the UI; an unchanged value writes nothing", async () => {
    const svc = await open();
    const saved = await svc.capture("!n call the vendor", at(9));
    changes = [];
    const r = await svc.change(
      { path: saved.path, change: { field: "type", type: "action" } },
      at(10),
    );
    expect(apiCalls["entry.change"].output.safeParse(r).success).toBe(true);
    expect(r).toMatchObject({ changed: true, path: saved.path });
    // Told at once, not only when the watcher catches up (it may also still report the capture).
    expect(changed()).toContain(saved.path);
    expect(svc.today(at(12)).groups[0]?.entries[0]).toMatchObject({ type: "action", open: true });

    const file = join(vault, saved.path);
    const before = await readFile(file, "utf8");
    const same = await svc.change({ path: saved.path, change: { field: "type", type: "action" } });
    expect(same.changed).toBe(false);
    expect(await readFile(file, "utf8")).toBe(before);
  });
});

describe("VaultService trash and undo (M1.8c)", () => {
  const at = (h: number, m = 0) => new Date(2027, 0, 15, h, m, 0);
  const text = (path: string) => readFile(join(vault, path), "utf8");
  const bodies = (svc: VaultService) =>
    svc
      .today(at(12))
      .groups.flatMap((g) => g.entries.map((e) => e.body.trim()))
      .sort();

  it("moves an entry to the trash and puts it back, byte for byte", async () => {
    const svc = await open();
    const saved = await svc.capture("#harbor !n walrus count", at(9));
    const before = await text(saved.path);
    changes = [];

    const trashed = await svc.trash(saved.path);
    expect(apiCalls["entry.trash"].output.safeParse(trashed).success).toBe(true);
    expect(trashed).toEqual({ path: saved.path, trashed: `.trash/${saved.path}` });
    expect(await text(trashed.trashed)).toBe(before);
    expect(bodies(svc)).toEqual([]);
    expect(changed()).toContain(saved.path);

    const undone = await svc.undo();
    expect(apiCalls["entry.undo"].output.safeParse(undone).success).toBe(true);
    expect(undone).toEqual({ undone: { action: "trash", path: saved.path } });
    expect(await text(saved.path)).toBe(before);
    expect(bodies(svc)).toEqual(["walrus count"]);
    expect(await svc.undo()).toEqual({});
  });

  it("undoes newest first: a change, an edit, a resolve and a trash", async () => {
    const svc = await open();
    const loop = await svc.capture("#harbor !b keys missing", at(9));
    const original = await text(loop.path);

    await svc.change({ path: loop.path, change: { field: "project", project: "atlas" } }, at(10));
    const afterChange = await text(loop.path);
    const read = await svc.read(loop.path);
    await svc.update({ ...read.entry, text: "#atlas !b keys still missing" }, at(10));
    const afterEdit = await text(loop.path);
    const resolved = await svc.resolve({ path: loop.path, text: "keys arrived" }, at(11));
    const other = await svc.capture("!n unrelated", at(11));
    await svc.trash(other.path);

    expect((await svc.undo()).undone).toEqual({ action: "trash", path: other.path });
    expect((await svc.undo()).undone).toEqual({ action: "resolve", path: loop.path });
    // The resolution is never deleted: it goes to the trash, and the loop is open again.
    expect(await text(`.trash/${resolved.path}`)).toContain("keys arrived");
    expect(svc.today(at(12)).groups.flatMap((g) => g.entries)).toContainEqual(
      expect.objectContaining({ path: loop.path, open: true }),
    );
    expect(await text(loop.path)).toBe(afterEdit);
    expect((await svc.undo()).undone).toEqual({ action: "edit", path: loop.path });
    expect(await text(loop.path)).toBe(afterChange);
    expect((await svc.undo()).undone).toEqual({
      action: "change",
      field: "project",
      path: loop.path,
    });
    expect(await text(loop.path)).toBe(original);
    expect(await svc.undo()).toEqual({});
  });

  it("does not record a change or an edit that wrote nothing", async () => {
    const svc = await open();
    const saved = await svc.capture("!a call the vendor", at(9));
    await svc.change({ path: saved.path, change: { field: "type", type: "action" } }, at(10));
    const read = await svc.read(saved.path);
    await svc.update({ ...read.entry, text: read.entry.text }, at(10));
    expect(await svc.undo()).toEqual({});
  });

  it("stops when the file changed since, writes nothing, and moves on to the action before", async () => {
    const svc = await open();
    const first = await svc.capture("!n first", at(9));
    const second = await svc.capture("!n second", at(9));
    await svc.trash(first.path);
    await svc.change({ path: second.path, change: { field: "type", type: "action" } }, at(10));
    const handEdited = `${await text(second.path)}edited by hand\n`;
    await writeFile(join(vault, second.path), handEdited);

    await expect(svc.undo()).rejects.toMatchObject({ code: "VAULT_FILE_CHANGED" });
    expect(await text(second.path)).toBe(handEdited);
    // That action can never be undone, so the next undo reaches the trash before it.
    expect((await svc.undo()).undone).toEqual({ action: "trash", path: first.path });
  });

  it("never replaces a file that took a trashed entry's place", async () => {
    const svc = await open();
    const saved = await svc.capture("!n walrus", at(9));
    await svc.trash(saved.path);
    await writeFile(join(vault, saved.path), "someone else's file");
    await expect(svc.undo()).rejects.toMatchObject({ code: "VAULT_FILE_EXISTS" });
    expect(await text(saved.path)).toBe("someone else's file");
    expect(await text(`.trash/${saved.path}`)).toContain("walrus");
    expect(await svc.undo()).toEqual({});
  });

  it("keeps the action to try again when the failure is not about the file", async () => {
    const svc = await open();
    const saved = await svc.capture("!n walrus", at(9));
    await svc.trash(saved.path);
    // A folder where the entry's folder should be: putting it back fails to write.
    const folder = join(vault, saved.path, "..");
    await rename(folder, `${folder}-moved`);
    await writeFile(folder, "not a folder");
    await expect(svc.undo()).rejects.toMatchObject({ code: "VAULT_WRITE_FAILED" });
    await rm(folder);
    await rename(`${folder}-moved`, folder);
    expect((await svc.undo()).undone).toEqual({ action: "trash", path: saved.path });
  });

  it("refuses to trash an entry that is gone", async () => {
    const svc = await open();
    await expect(svc.trash("entries/2026/12/gone.md")).rejects.toMatchObject({
      code: "VAULT_FILE_NOT_FOUND",
    });
    expect(await svc.undo()).toEqual({});
  });

  it("starts with no history when the vault opens again", async () => {
    const svc = await open();
    const saved = await svc.capture("!n walrus", at(9));
    await svc.trash(saved.path);
    await svc.close();
    service = undefined;
    const again = await open();
    expect(await again.undo()).toEqual({});
  });
});

describe("the project screen (M1.9a)", () => {
  const at = (d: number, h = 9) => new Date(2027, 0, d, h, 0, 0);

  it("lists projects not archived, newest logged first, then those with no entries by name", async () => {
    await writeFile(
      join(vault, "projects/old.md"),
      "---\nv: 1\nslug: old\nname: Old work\narchived: true\n---\n",
    );
    const svc = await open();
    await svc.addProject({ slug: "zeta", name: "Zeta" });
    await svc.addProject({ slug: "beta", name: "Beta", aliases: ["ب"] });
    const list = svc.projectList();
    expect(apiCalls["project.list"].output.safeParse(list).success).toBe(true);
    // In the example, harbor was logged last (17:10), then atlas (16:00).
    expect(list.projects.map((p) => p.slug)).toEqual(["harbor", "atlas", "beta", "zeta"]);
    expect(list.projects[1]).toEqual({
      slug: "atlas",
      name: "Atlas checkout redesign",
      aliases: ["atlas", "checkout", "new checkout", "الدفع الجديد"],
      status: "on-track",
      lastLogged: "2026-12-02T16:00:03+03:00",
    });
    expect(list.projects[2]).toMatchObject({ aliases: ["ب"], status: "unset" });
    expect(list.projects[2]?.lastLogged).toBeUndefined();

    await svc.capture("#atlas !n back on it", at(10));
    expect(svc.projectList().projects.map((p) => p.slug)).toEqual([
      "atlas",
      "harbor",
      "beta",
      "zeta",
    ]);
  });

  it("lists archived projects last, marked, only when asked (the palette, M1.11c)", async () => {
    await writeFile(
      join(vault, "projects/old.md"),
      "---\nv: 1\nslug: old\nname: Old work\narchived: true\n---\n",
    );
    const svc = await open();
    const list = svc.projectList({ includeArchived: true });
    expect(apiCalls["project.list"].output.safeParse(list).success).toBe(true);
    expect(list.projects.map((p) => p.slug)).toEqual(["harbor", "atlas", "old"]);
    expect(list.projects[2]).toMatchObject({ slug: "old", archived: true });
    expect(list.projects[0]?.archived).toBeUndefined();
    expect(svc.projectList({}).projects.map((p) => p.slug)).not.toContain("old");
  });

  it("builds the status card and timeline from the project's entries", async () => {
    const svc = await open();
    await svc.capture("#atlas !a send the contract due:2027-01-20", at(10));
    await svc.capture("#atlas !a call legal", at(11));
    await svc.capture("#atlas !w vendor quote due:2027-01-12", at(12));
    await svc.capture("#atlas !r might slip", at(13));
    await svc.capture("#harbor !a not this project due:2027-01-11", at(14));
    for (let i = 1; i <= 6; i++) await svc.capture(`#atlas !d decision ${i}`, at(14 + i));

    const view = svc.projectView("atlas");
    expect(apiCalls["project.view"].output.safeParse(view).success).toBe(true);
    expect(view.project).toEqual({
      slug: "atlas",
      name: "Atlas checkout redesign",
      archived: false,
    });
    expect(view.status).toBe("on-track");
    expect(view.statusEntry).toMatchObject({
      type: "status",
      occurred: "2026-11-30T10:00:00+03:00",
    });
    // In types.yaml's order: the example's open blocker, then the new ones.
    expect(view.loops.map((l) => [l.type, l.count])).toEqual([
      ["blocker", 1],
      ["risk", 1],
      ["action", 2],
      ["waiting", 1],
    ]);
    expect(view.loops[2]).toMatchObject({ label: "Action", labelAr: "إجراء" });
    // Soonest due first, none last; the example's action is resolved, so it is not here.
    expect(view.nextActions.map((e) => e.body.trim())).toEqual([
      "vendor quote",
      "send the contract",
      "call legal",
    ]);
    expect(view.nextActions.every((e) => e.open)).toBe(true);
    expect(view.decisions.map((e) => e.body.trim())).toEqual([
      "decision 6",
      "decision 5",
      "decision 4",
      "decision 3",
      "decision 2",
    ]);
    // Every atlas entry, newest happened first: 10 new, 6 in the example.
    expect(view.timeline).toHaveLength(16);
    expect(view.timeline[0]?.body.trim()).toBe("decision 6");
    expect(view.timeline.at(-1)?.type).toBe("status");
    expect(view.timeline.some((e) => e.project !== "atlas")).toBe(false);
  });

  it("says unset for a project with no status, and refuses one with no file", async () => {
    const svc = await open();
    const harbor = svc.projectView("harbor");
    expect(harbor.status).toBe("unset");
    expect(harbor.statusEntry).toBeUndefined();
    expect(harbor.loops).toEqual([]);
    expect(harbor.nextActions).toEqual([]);
    expect(harbor.decisions).toEqual([]);
    expect(harbor.timeline.map((e) => e.type)).toEqual(["update"]);
    expect(() => svc.projectView("nowhere")).toThrow(
      expect.objectContaining({ code: "VAULT_FILE_NOT_FOUND" }),
    );
  });
});

describe("the timeline (M1.10a)", () => {
  const at = (h: number) => new Date(2027, 0, 15, h, 0, 0);

  it("lists every entry, the Inbox's too, newest happened first, open loops marked", async () => {
    const svc = await open();
    const before = svc.timelineView().entries.length;
    await svc.capture("#harbor !a call legal", at(10));
    await svc.capture("no project here", at(11));
    await svc.capture("#atlas !d went with vendor B ^2026-11-01", at(12));

    const view = svc.timelineView();
    expect(apiCalls["timeline.view"].output.safeParse(view).success).toBe(true);
    expect(view.entries).toHaveLength(before + 3);
    const occurred = view.entries.map((e) => e.occurred);
    expect([...occurred].sort().reverse()).toEqual(occurred);
    const body = (text: string) => view.entries.find((e) => e.body.trim() === text);
    expect(body("call legal")).toMatchObject({ project: "harbor", open: true });
    expect(body("call legal")?.typeLabel).toEqual({ label: "Action", labelAr: "إجراء" });
    expect(body("no project here")?.project).toBeUndefined();
    // Said to have happened on 1 Nov, so it sits below today's entries.
    expect(body("went with vendor B")?.occurred.slice(0, 10)).toBe("2026-11-01");
    expect(occurred.indexOf(body("went with vendor B")?.occurred ?? "")).toBeGreaterThan(1);
  });
});

describe("search (M1.11a)", () => {
  const at = (h: number) => new Date(2027, 0, 15, h, 0, 0);

  it("finds entries by words, Arabic folded, newest first, open loops marked", async () => {
    const svc = await open();
    await svc.capture("#harbor !a call the quokka lawyer", at(10));
    await svc.capture("مراجعة العقد مع الشركة", at(11));
    await svc.capture("#atlas quokka notes", at(12));

    const found = svc.search("quokka");
    expect(apiCalls["search.run"].output.safeParse(found).success).toBe(true);
    expect(found.entries.map((e) => e.body.trim())).toEqual([
      "quokka notes",
      "call the quokka lawyer",
    ]);
    expect(found.entries[1]).toMatchObject({ project: "harbor", open: true });
    expect(found.total).toBe(2);
    // Without the article, with an alef form and a diacritic.
    expect(svc.search("عَقد شركة").entries.map((e) => e.body.trim())).toEqual([
      "مراجعة العقد مع الشركة",
    ]);
    expect(svc.search("   ")).toEqual({ entries: [], total: 0, unreadable: 0 });
  });
});

describe("the Inbox and Problems (M1.11b)", () => {
  const at = (h: number) => new Date(2027, 0, 15, h, 0, 0);
  const broken = "entries/2026/12/2026-12-04T0900_note_01JEBROKEN.md";

  it("lists entries with no project, newest first, and counts them", async () => {
    const svc = await open();
    const before = svc.inboxView().entries.length;
    await svc.capture("no project here", at(10));
    await svc.capture("#harbor !a call legal", at(11));
    await svc.capture("!a ask about the quokka", at(12));

    const view = svc.inboxView();
    expect(apiCalls["inbox.view"].output.safeParse(view).success).toBe(true);
    expect(view.entries).toHaveLength(before + 2);
    expect(view.entries.slice(0, 2).map((e) => e.body.trim())).toEqual([
      "ask about the quokka",
      "no project here",
    ]);
    expect(view.entries[0]).toMatchObject({ open: true, typeLabel: { label: "Action" } });
    expect(view.entries.every((e) => e.project === undefined)).toBe(true);
    expect(svc.counts()).toEqual({ inbox: before + 2, problems: 0 });
  });

  it("lists the files it could not read, and shows only those in the folder", async () => {
    await writeFile(join(vault, broken), "---\nv: 1\nid: [unclosed\n---\nbody\n");
    const svc = await open();

    const { problems } = svc.problemsList();
    expect(apiCalls["problems.list"].output.safeParse({ problems }).success).toBe(true);
    expect(problems).toEqual([{ path: broken, code: "YAML_INVALID", message: expect.any(String) }]);
    expect(svc.counts().problems).toBe(1);
    expect(await svc.revealTarget(broken)).toBe(join(vault, ...broken.split("/")));
    // Never a path the Problems list doesn't name.
    for (const path of ["ngz.yaml", "../outside.md", `${broken}x`]) {
      await expect(svc.revealTarget(path)).rejects.toMatchObject({
        code: "VAULT_FILE_NOT_FOUND",
      });
    }
  });

  it("shows the vault's folder when a Problem's file is missing", async () => {
    const svc = await open();
    const index = (svc as unknown as { index: VaultIndex }).index;
    vi.spyOn(index, "problems").mockReturnValue([
      { path: "types.yaml.gone", code: "FILE_MISSING", message: "types.yaml is required" },
    ]);
    expect(await svc.revealTarget("types.yaml.gone")).toBe(join(vault, "ngz.yaml"));
  });
});

describe("setting a status (M1.9b)", () => {
  it("saves a status entry the card shows, and undo puts the status back", async () => {
    const svc = await open();
    const saved = await svc.setStatus(
      { slug: "harbor", status: "blocked", text: "waiting on legal" },
      now,
    );
    expect(apiCalls["project.setStatus"].output.safeParse(saved).success).toBe(true);
    expect(saved.entry).toMatchObject({ type: "status", project: "harbor", status: "blocked" });
    expect(changed()).toContain(saved.path);
    const view = svc.projectView("harbor");
    expect(view.status).toBe("blocked");
    expect(view.statusEntry?.body.trim()).toBe("waiting on legal");
    expect(view.timeline.map((e) => e.type)).toContain("status");

    expect((await svc.undo()).undone).toEqual({ action: "status", project: "harbor" });
    // Never deleted: the status entry is in the trash, and the project has no status again.
    expect(await readFile(join(vault, ".trash", saved.path), "utf8")).toContain("waiting on legal");
    expect(svc.projectView("harbor").status).toBe("unset");
  });

  it("refuses a project with no file and records nothing to undo", async () => {
    const svc = await open();
    await expect(
      svc.setStatus({ slug: "nowhere", status: "done", text: "x" }, now),
    ).rejects.toMatchObject({ code: "VAULT_FILE_NOT_FOUND" });
    expect(await svc.undo()).toEqual({});
  });
});

describe("renaming a project (M1.9c)", () => {
  it("changes only the name, keeping the file's other keys and body", async () => {
    const svc = await open();
    const result = await svc.renameProject({ slug: "harbor", name: "مرفأ الشريك" });
    expect(apiCalls["project.rename"].output.safeParse(result).success).toBe(true);
    expect(result).toMatchObject({ path: "projects/harbor.md", entries: 0 });
    const text = await readFile(join(vault, "projects/harbor.md"), "utf8");
    expect(text).toContain("name: مرفأ الشريك");
    expect(text).toContain("aliases: [harbor, partner api]");
    expect(text).toContain("Fictional example project");
    expect(changed()).toContain("projects/harbor.md");
    expect(svc.projectList().projects.find((p) => p.slug === "harbor")?.name).toBe("مرفأ الشريك");
    // Not in the undo history (ADR-0025 §4).
    expect(await svc.undo()).toEqual({});
  });

  it("writes nothing when neither the name nor the slug changes", async () => {
    const svc = await open();
    const before = await readFile(join(vault, "projects/harbor.md"), "utf8");
    const result = await svc.renameProject({
      slug: "harbor",
      name: "Harbor partner integration",
      newSlug: "harbor",
    });
    expect(result.entries).toBe(0);
    expect(await readFile(join(vault, "projects/harbor.md"), "utf8")).toBe(before);
    expect(changed()).toEqual([]);
  });

  it("runs a slug rename like the CLI, then sets the name; #newslug works next", async () => {
    const svc = await open();
    const atlasEntries = svc.projectView("atlas").timeline.length;
    const result = await svc.renameProject({ slug: "atlas", name: "Orion", newSlug: "orion" });
    expect(result).toMatchObject({ path: "projects/orion.md", entries: atlasEntries });
    expect(result.project).toMatchObject({ slug: "orion", name: "Orion" });
    expect(result.project.aliases).toContain("atlas");
    // Never deleted: the old project file is in the trash.
    expect(await readFile(join(vault, ".trash/projects/atlas.md"), "utf8")).toContain("atlas");
    expect(svc.projectView("orion").timeline).toHaveLength(atlasEntries);
    expect(() => svc.projectView("atlas")).toThrow(
      expect.objectContaining({ code: "VAULT_FILE_NOT_FOUND" }),
    );
    expect(changed()).toEqual(expect.arrayContaining(["projects/atlas.md", "projects/orion.md"]));
    const next = await svc.capture("#orion !n first under the new name", now);
    expect(next.entry.project).toBe("orion");
  });

  it("refuses a taken slug or a missing project and changes nothing", async () => {
    const svc = await open();
    await expect(
      svc.renameProject({ slug: "atlas", name: "Atlas", newSlug: "harbor" }),
    ).rejects.toMatchObject({ code: "VAULT_FILE_EXISTS" });
    await expect(svc.renameProject({ slug: "nowhere", name: "X" })).rejects.toMatchObject({
      code: "VAULT_FILE_NOT_FOUND",
    });
    expect(svc.projectView("atlas").project.slug).toBe("atlas");
    expect(changed()).toEqual([]);
  });
});

describe("suggestions in the capture input (M1.7c)", () => {
  it("gives the projects not archived, the types and the people, with aliases", async () => {
    await writeFile(
      join(vault, "projects/old.md"),
      "---\nv: 1\nslug: old\nname: Old work\narchived: true\n---\n",
    );
    const svc = await open();
    const words = svc.vocabulary();
    expect(apiCalls["entry.vocabulary"].output.safeParse(words).success).toBe(true);
    expect(words.projects.map((p) => p.slug).sort()).toEqual(["atlas", "harbor"]);
    expect(words.projects.find((p) => p.slug === "atlas")?.aliases).toContain("الدفع الجديد");
    expect(words.types.map((t) => t.key)).toContain("decision");
    expect(words.people.find((p) => p.handle === "sara")).toMatchObject({ name: "Sara Haddad" });
  });

  it("saves #project !status at risk as a status entry, and !status Pending as a note", async () => {
    const svc = await open();
    const at = new Date(2027, 0, 15, 9);
    const risk = await svc.capture("#atlas !status at risk vendor late", at);
    expect(risk.entry).toMatchObject({ type: "status", status: "at-risk" });
    expect(svc.projectView("atlas").status).toBe("at-risk");
    const pending = await svc.capture("#atlas !status Pending", at);
    expect(pending.entry.type).toBe("note");
    expect(pending.hints).toContainEqual({ code: "STATUS_NOT_READ", raw: "!status" });
  });
});
