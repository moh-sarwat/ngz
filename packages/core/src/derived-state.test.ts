// Derived state over a temp copy of examples/vault. In the example, the atlas blocker is
// open, the atlas action is resolved, atlas is on-track, harbor has no status, and one
// update has no project. Nothing here uses AI, so this is also the AI-off path.
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { EntryFrontmatter } from "@ngz/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { moveToTrash } from "./trash.js";
import { VaultIndex } from "./vault-index.js";
import { createEntry } from "./write.js";

const example = join(dirname(fileURLToPath(import.meta.url)), "../../../examples/vault");
const blocker = {
  id: "01JE8ZK3QF7Y2M4N6P8R0T2V4W",
  path: "entries/2026/12/2026-12-02T1420_blocker_01JE8ZK3QF.md",
};
const inboxUpdateId = "01JE9D5F6G7H8J9K0M1N2P3Q4R";

let root: string;
let vault: string;
let index: VaultIndex;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "ngz-derived-"));
  vault = join(root, "vault");
  await cp(example, vault, { recursive: true });
  index = VaultIndex.open(vault);
  await index.reindex();
});

afterEach(async () => {
  index.close();
  await rm(root, { recursive: true, force: true });
});

/** A ULID made from a number, early in the id so file names (first 10 chars) differ. */
const id = (n: number) => `01JF${String(n).padStart(4, "0")}${"0".repeat(18)}`;

/** Saves an entry through core and updates the index with it; returns its path. */
async function add(n: number, fields: Partial<EntryFrontmatter>, body = "Text."): Promise<string> {
  const at = fields.occurred ?? "2026-12-03T09:00:00+03:00";
  const file = await createEntry(
    vault,
    { v: 1, id: id(n), type: "note", occurred: at, created: at, source: "cli", ...fields },
    body,
  );
  await index.update([file.path]);
  return file.path;
}

async function put(rel: string, text: string): Promise<void> {
  await mkdir(dirname(join(vault, rel)), { recursive: true });
  await writeFile(join(vault, rel), text, "utf8");
  await index.update([rel]);
}

const loopIds = (project?: string) =>
  index.openLoops(project === undefined ? {} : { project }).map((e) => e.id);
const statusOf = (slug: string) => index.projectStates().find((p) => p.slug === slug)?.status;

describe("open loops", () => {
  it("lists the example's open blocker and not its resolved action", () => {
    const loops = index.openLoops();
    expect(loops.map((e) => e.path)).toEqual([blocker.path]);
    expect(loops[0]).toMatchObject({ type: "blocker", project: "atlas", people: ["sara"] });
    expect(loops[0]?.body).toContain("Payment provider");
  });

  it("is closed by any entry that names it in resolves, not only a resolution", async () => {
    await add(1, { type: "decision", project: "atlas", resolves: blocker.id });
    expect(loopIds()).toEqual([]);
  });

  it("reopens when the entry that resolved it goes to the trash", async () => {
    const resolution = await add(1, { type: "resolution", project: "atlas", resolves: blocker.id });
    expect(loopIds()).toEqual([]);
    const moved = await moveToTrash(vault, resolution);
    await index.update([moved.from, moved.to]);
    expect(loopIds()).toEqual([blocker.id]);
  });

  it("lists oldest first, with owner and due, and filters by project", async () => {
    await add(1, {
      type: "action",
      project: "harbor",
      occurred: "2026-11-01T08:00:00Z",
      created: "2026-11-01T08:00:00Z",
      owner: "omar",
      due: "2026-12-10",
    });
    await add(2, {
      type: "risk",
      occurred: "2026-12-05T08:00:00Z",
      created: "2026-12-05T08:00:00Z",
    });
    expect(loopIds()).toEqual([id(1), blocker.id, id(2)]);
    expect(index.openLoops()[0]).toMatchObject({ owner: "omar", due: "2026-12-10" });
    expect(loopIds("harbor")).toEqual([id(1)]);
    expect(loopIds("atlas")).toEqual([blocker.id]);
    expect(loopIds("nowhere")).toEqual([]);
  });

  it("orders by the moment, whatever the UTC offset", async () => {
    // 10:00 at +03:00 is 07:00Z, earlier than the 08:00Z entry written later in the day.
    await add(1, {
      type: "risk",
      occurred: "2026-12-04T08:00:00Z",
      created: "2026-12-04T08:00:00Z",
    });
    await add(2, {
      type: "risk",
      occurred: "2026-12-04T10:00:00+03:00",
      created: "2026-12-04T10:00:00+03:00",
    });
    expect(loopIds().slice(1)).toEqual([id(2), id(1)]);
  });

  it("lists both copies of a duplicated id, and one resolves closes both", async () => {
    const copy = "entries/2026/12/conflict-copy.md";
    await put(copy, await readFile(join(example, blocker.path), "utf8"));
    expect(index.openLoops().map((e) => e.path)).toEqual([blocker.path, copy].sort());
    await add(1, { type: "resolution", project: "atlas", resolves: blocker.id });
    expect(loopIds()).toEqual([]);
  });

  it("uses types.yaml's loop flags, and an unknown type is not a loop", async () => {
    await add(1, { type: "note", project: "atlas" });
    await add(2, { type: "gizmo", project: "atlas" });
    await put(
      "types.yaml",
      [
        "- {key: blocker, label: Blocker, label_ar: عائق, letter: b, loop: false}",
        "- {key: note, label: Note, label_ar: ملاحظة, letter: n, loop: true}",
        "",
      ].join("\n"),
    );
    expect(loopIds()).toEqual([id(1)]);
    expect(index.problems().filter((p) => p.code === "TYPE_UNKNOWN").length).toBeGreaterThan(0);
  });

  it("falls back to the built-in loop types while types.yaml is unusable (ADR-0009)", async () => {
    await add(1, { type: "waiting", project: "harbor" });
    await put("types.yaml", "- {key: [unclosed\n");
    expect(loopIds()).toEqual([blocker.id, id(1)]);
    expect(index.problems().map((p) => p.path)).toContain("types.yaml");

    await rm(join(vault, "types.yaml"));
    await index.update(["types.yaml"]);
    expect(loopIds()).toEqual([blocker.id, id(1)]);
  });
});

describe("project status", () => {
  it("gives the example's statuses, in path order", () => {
    const states = index.projectStates();
    expect(states.map((p) => [p.slug, p.status])).toEqual([
      ["atlas", "on-track"],
      ["harbor", "unset"],
    ]);
    expect(states[0]).toMatchObject({ name: "Atlas checkout redesign", archived: false });
    expect(states[0]?.statusEntry?.body).toContain("Design signed off");
    expect(states[1]?.statusEntry).toBeUndefined();
  });

  it("takes the latest status by occurred, not by when it was logged", async () => {
    await add(1, {
      type: "status",
      project: "atlas",
      status: "blocked",
      occurred: "2026-12-02T09:00:00+03:00",
      created: "2026-12-02T09:00:00+03:00",
    });
    expect(statusOf("atlas")).toBe("blocked");
    // Logged later, but it happened before the blocked one.
    await add(2, {
      type: "status",
      project: "atlas",
      status: "done",
      occurred: "2026-12-01T09:00:00+03:00",
      created: "2026-12-05T09:00:00+03:00",
    });
    expect(statusOf("atlas")).toBe("blocked");
  });

  it("breaks a tie on occurred by created, then by id", async () => {
    const at = "2026-12-06T09:00:00Z";
    await add(2, {
      type: "status",
      project: "harbor",
      status: "paused",
      occurred: at,
      created: at,
    });
    await add(1, {
      type: "status",
      project: "harbor",
      status: "at-risk",
      occurred: at,
      created: "2026-12-06T10:00:00Z",
    });
    expect(statusOf("harbor")).toBe("at-risk");
    await add(3, {
      type: "status",
      project: "harbor",
      status: "done",
      occurred: at,
      created: "2026-12-06T10:00:00Z",
    });
    expect(statusOf("harbor")).toBe("done");
  });

  it("goes back to the previous status when the latest is trashed, and to unset after", async () => {
    const latest = await add(1, { type: "status", project: "atlas", status: "at-risk" });
    expect(statusOf("atlas")).toBe("at-risk");
    const moved = await moveToTrash(vault, latest);
    await index.update([moved.from, moved.to]);
    expect(statusOf("atlas")).toBe("on-track");

    await rm(join(vault, "entries/2026/11"), { recursive: true });
    await index.update(["entries/2026/11"]);
    expect(statusOf("atlas")).toBe("unset");
  });

  it("shows archived projects, and ignores statuses for projects with no file", async () => {
    await put(
      "projects/kite.md",
      "---\nv: 1\nslug: kite\nname: طائرة ورقية\narchived: true\n---\n",
    );
    await add(1, { type: "status", project: "nowhere", status: "blocked" });
    const kite = index.projectStates().find((p) => p.slug === "kite");
    expect(kite).toMatchObject({ name: "طائرة ورقية", archived: true, status: "unset" });
    expect(index.projectStates().map((p) => p.slug)).toEqual(["atlas", "harbor", "kite"]);
  });
});

describe("inbox", () => {
  it("lists entries with no project, newest first", async () => {
    expect(index.inbox().map((e) => e.id)).toEqual([inboxUpdateId]);
    await add(1, { occurred: "2026-12-10T09:00:00Z", created: "2026-12-10T09:00:00Z" }, "Later.");
    await add(2, { occurred: "2026-01-01T09:00:00Z", created: "2026-01-01T09:00:00Z" }, "Earlier.");
    await add(3, { project: "nowhere" }, "Flagged: its project has no file, so not Inbox.");
    expect(index.inbox().map((e) => e.id)).toEqual([id(1), inboxUpdateId, id(2)]);
  });

  it("drops an entry once it is given a project", async () => {
    const path = await add(1, { type: "risk" });
    expect(index.inbox().map((e) => e.id)).toContain(id(1));
    const text = (await readFile(join(vault, path), "utf8")).replace(
      "type: risk",
      "type: risk\nproject: harbor",
    );
    await put(path, text);
    expect(index.inbox().map((e) => e.id)).not.toContain(id(1));
    expect(loopIds("harbor")).toEqual([id(1)]);
  });
});

describe("when each project was last logged", () => {
  it("is the newest created per project, whatever happened when", async () => {
    expect(Object.fromEntries(index.lastLogged())).toEqual({
      atlas: "2026-12-02T16:00:03+03:00",
      harbor: "2026-12-02T17:10:20+03:00",
    });
    // Logged later about an earlier day: it counts by when it was logged.
    await add(1, {
      project: "atlas",
      occurred: "2026-01-01T09:00:00Z",
      created: "2026-12-20T09:00:00Z",
    });
    // Happened later but logged earlier: it does not.
    await add(2, {
      project: "harbor",
      occurred: "2030-01-01T09:00:00Z",
      created: "2026-11-01T09:00:00Z",
    });
    expect(index.lastLogged().get("atlas")).toBe("2026-12-20T09:00:00Z");
    expect(index.lastLogged().get("harbor")).toBe("2026-12-02T17:10:20+03:00");
  });

  it("compares moments, not text, across UTC offsets", async () => {
    // 15:00 in UTC+3 is 12:00Z: earlier than 13:00Z although it sorts later as text.
    await add(1, { project: "harbor", created: "2026-12-20T15:00:00+03:00" });
    await add(2, { project: "harbor", created: "2026-12-20T13:00:00Z" });
    expect(index.lastLogged().get("harbor")).toBe("2026-12-20T13:00:00Z");
  });
});

describe("a day's entries", () => {
  // 2026-12-20 in UTC+3: from 2026-12-19T21:00Z up to 2026-12-20T21:00Z.
  const day = {
    start: Date.parse("2026-12-20T00:00:00+03:00"),
    end: Date.parse("2026-12-21T00:00:00+03:00"),
  };
  const dayIds = () => index.dayEntries(day).map((e) => e.id);

  it("lists entries logged that day or that happened that day, newest logged first", async () => {
    expect(dayIds()).toEqual([]);
    await add(1, { occurred: "2026-12-20T09:00:00+03:00", created: "2026-12-20T09:00:00+03:00" });
    // Logged that day about an earlier day.
    await add(2, { occurred: "2026-12-01T09:00:00+03:00", created: "2026-12-20T10:00:00+03:00" });
    // Logged earlier about that day.
    await add(3, { occurred: "2026-12-20T15:00:00+03:00", created: "2026-12-18T10:00:00+03:00" });
    // Neither.
    await add(4, { occurred: "2026-12-19T23:59:00+03:00", created: "2026-12-21T00:00:00+03:00" });
    expect(dayIds()).toEqual([id(2), id(1), id(3)]);
  });

  it("compares moments, whatever the UTC offset", async () => {
    // 22:30Z on the 19th is 01:30 on the 20th in UTC+3: inside the day.
    await add(1, { occurred: "2026-12-19T22:30:00Z", created: "2026-12-19T22:30:00Z" });
    // 20:30Z on the 19th is 23:30 on the 19th in UTC+3: outside.
    await add(2, { occurred: "2026-12-19T20:30:00Z", created: "2026-12-19T20:30:00Z" });
    expect(dayIds()).toEqual([id(1)]);
  });

  it("carries created on each summary", async () => {
    await add(1, { occurred: "2026-12-01T09:00:00+03:00", created: "2026-12-20T10:00:00+03:00" });
    expect(index.dayEntries(day)[0]?.created).toBe("2026-12-20T10:00:00+03:00");
  });
});

describe("the newest entry", () => {
  it("is the latest logged, not the latest happened", async () => {
    await add(1, { occurred: "2030-01-01T09:00:00Z", created: "2026-12-20T09:00:00Z" });
    await add(2, { occurred: "2026-01-01T09:00:00Z", created: "2026-12-20T10:00:00Z" });
    expect(index.newestEntry()?.id).toBe(id(2));
  });

  it("breaks a tie on created by the later id", async () => {
    const at = "2026-12-20T09:00:00Z";
    await add(2, { occurred: at, created: at });
    await add(1, { occurred: at, created: at });
    expect(index.newestEntry()?.id).toBe(id(2));
  });

  it("goes back to the one before when the newest is trashed, and is undefined with none", async () => {
    const path = await add(1, {
      created: "2027-01-01T09:00:00Z",
      occurred: "2027-01-01T09:00:00Z",
    });
    expect(index.newestEntry()?.id).toBe(id(1));
    const moved = await moveToTrash(vault, path);
    await index.update([moved.from, moved.to]);
    expect(index.newestEntry()?.id).not.toBe(id(1));

    const empty = join(root, "empty");
    await mkdir(empty);
    const none = VaultIndex.open(empty);
    try {
      expect(none.newestEntry()).toBeUndefined();
    } finally {
      none.close();
    }
  });
});
