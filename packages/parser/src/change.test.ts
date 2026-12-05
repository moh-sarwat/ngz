// Changing and resolving entries from a list, in a temp copy of examples/vault (ADR-0024).
// Nothing here uses AI, so these tests are the AI-off path.
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NgzError } from "@ngz/contracts";
import { readEntry } from "@ngz/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { captureEntry, loadCaptureVault } from "./capture.js";
import { changeEntry, readDateText, resolveEntry, setProjectStatus } from "./change.js";

const example = join(import.meta.dirname, "../../../examples/vault");
const captured = new Date(2026, 11, 3, 10, 14, 30); // Thursday 3 December 2026, local time
const later = new Date(2026, 11, 3, 11, 0, 0);

let vault: string;

beforeEach(async () => {
  vault = await mkdtemp(join(tmpdir(), "ngz-change-"));
  await cp(example, vault, { recursive: true });
});

afterEach(async () => {
  await rm(vault, { recursive: true, force: true });
});

async function capture(line: string) {
  return captureEntry(await loadCaptureVault(vault), line, { source: "typed", now: captured });
}

async function change(path: string, c: Parameters<typeof changeEntry>[2]) {
  return changeEntry(await loadCaptureVault(vault), path, c, later);
}

async function code(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return error instanceof NgzError ? error.code : String(error);
  }
}

describe("changeEntry", () => {
  it("changes the type, keeps the file name and sets edited", async () => {
    const saved = await capture("#atlas !n call the vendor");
    const r = await change(saved.path, { field: "type", type: "action" });
    expect(r.changed).toBe(true);
    expect(r.path).toBe(saved.path);
    expect(r.entry.type).toBe("action");
    expect(r.entry.edited).toMatch(/^2026-12-03T11:00:00/);
    expect(r.entry.project).toBe("atlas");
    const text = await readFile(join(vault, saved.path), "utf8");
    expect(text).toContain("call the vendor");
  });

  it("keeps owner and due when the new type has no use for them", async () => {
    const saved = await capture("!a send it @sara due:fri");
    const r = await change(saved.path, { field: "type", type: "note" });
    expect(r.entry).toMatchObject({ type: "note", owner: "sara", due: "2026-12-04" });
  });

  it("refuses a type the vault lacks, and system types on either side", async () => {
    const saved = await capture("!n hello");
    expect(await code(change(saved.path, { field: "type", type: "nope" }))).toBe(
      "VAULT_DATA_INVALID",
    );
    expect(await code(change(saved.path, { field: "type", type: "resolution" }))).toBe(
      "VAULT_DATA_INVALID",
    );
    const loop = await capture("!a fix it");
    const res = await resolveEntry(await loadCaptureVault(vault), loop.path, "done", () => true);
    expect(await code(change(res.path, { field: "type", type: "note" }))).toBe(
      "VAULT_DATA_INVALID",
    );
  });

  it("moves to a project and back to the Inbox", async () => {
    const saved = await capture("!n hello");
    const moved = await change(saved.path, { field: "project", project: "harbor" });
    expect(moved.entry.project).toBe("harbor");
    const inbox = await change(saved.path, { field: "project", project: null });
    expect(inbox.entry.project).toBeUndefined();
    const text = await readFile(join(vault, saved.path), "utf8");
    expect(text).not.toContain("project:");
  });

  it("refuses a project the vault does not have", async () => {
    const saved = await capture("!n hello");
    expect(await code(change(saved.path, { field: "project", project: "nowhere" }))).toBe(
      "VAULT_DATA_INVALID",
    );
  });

  it("sets and removes a due date on a type that has one, and only there", async () => {
    const action = await capture("!a send it");
    const set = await change(action.path, { field: "due", due: "2026-12-10" });
    expect(set.entry.due).toBe("2026-12-10");
    const removed = await change(action.path, { field: "due", due: null });
    expect(removed.entry.due).toBeUndefined();
    const note = await capture("!n hello");
    expect(await code(change(note.path, { field: "due", due: "2026-12-10" }))).toBe(
      "VAULT_DATA_INVALID",
    );
  });

  it("moves when it happened, keeping its clock time unless one is given", async () => {
    const saved = await capture("!n met them");
    const day = await change(saved.path, { field: "occurred", when: { date: "2026-12-01" } });
    expect(day.entry.occurred).toMatch(/^2026-12-01T10:14:00/);
    expect(day.path).toBe(saved.path);
    const timed = await change(saved.path, {
      field: "occurred",
      when: { date: "2026-12-01", time: "15:30" },
    });
    expect(timed.entry.occurred).toMatch(/^2026-12-01T15:30:00/);
  });

  it("leaves the file alone when the value is the same", async () => {
    const saved = await capture("#atlas !n hello");
    const before = await readFile(join(vault, saved.path), "utf8");
    expect((await change(saved.path, { field: "project", project: "atlas" })).changed).toBe(false);
    expect((await change(saved.path, { field: "type", type: "note" })).changed).toBe(false);
    const sameDay = { date: saved.entry.occurred.slice(0, 10) };
    expect((await change(saved.path, { field: "occurred", when: sameDay })).changed).toBe(false);
    expect(await readFile(join(vault, saved.path), "utf8")).toBe(before);
  });

  it("keeps keys NGZ does not know", async () => {
    const saved = await capture("!n hello");
    const file = join(vault, saved.path);
    const text = await readFile(file, "utf8");
    await writeFile(file, text.replace("source: typed", "source: typed\nmood: calm"));
    await change(saved.path, { field: "type", type: "update" });
    expect(await readFile(file, "utf8")).toContain("mood: calm");
  });

  it("says a missing entry is not found", async () => {
    expect(await code(change("entries/2026/12/gone.md", { field: "type", type: "note" }))).toBe(
      "VAULT_FILE_NOT_FOUND",
    );
  });
});

describe("resolveEntry", () => {
  it("saves a resolution entry in the loop's project", async () => {
    const loop = await capture("#harbor !b stuck on the API keys");
    const r = await resolveEntry(
      await loadCaptureVault(vault),
      loop.path,
      "  keys arrived  ",
      () => true,
      later,
    );
    expect(r.entry).toMatchObject({
      type: "resolution",
      project: "harbor",
      resolves: loop.entry.id,
      source: "typed",
      parse: { by: "user", reviewed: true },
    });
    expect(r.entry.occurred).toBe(r.entry.created);
    const read = await readEntry(vault, r.path);
    expect(read.ok && read.file.body).toBe("keys arrived\n");
  });

  it("refuses an entry that is not a loop, or one already resolved", async () => {
    const ctx = await loadCaptureVault(vault);
    const note = await capture("!n hello");
    expect(await code(resolveEntry(ctx, note.path, "x", () => true))).toBe("VAULT_DATA_INVALID");
    const loop = await capture("!r might slip");
    expect(await code(resolveEntry(ctx, loop.path, "x", () => false))).toBe("VAULT_DATA_INVALID");
  });

  it("says a missing loop is not found", async () => {
    const ctx = await loadCaptureVault(vault);
    expect(await code(resolveEntry(ctx, "entries/2026/12/gone.md", "x", () => true))).toBe(
      "VAULT_FILE_NOT_FOUND",
    );
  });
});

describe("setProjectStatus", () => {
  it("saves a status entry in the project with the note as its body", async () => {
    const r = await setProjectStatus(
      await loadCaptureVault(vault),
      "harbor",
      "at-risk",
      "  vendor is late  ",
      later,
    );
    expect(r.entry).toMatchObject({
      type: "status",
      project: "harbor",
      status: "at-risk",
      source: "typed",
      parse: { by: "user", reviewed: true },
    });
    expect(r.entry.occurred).toBe(r.entry.created);
    const read = await readEntry(vault, r.path);
    expect(read.ok && read.file.body).toBe("vendor is late\n");
  });

  it("refuses a project the vault does not have, and an empty note", async () => {
    const ctx = await loadCaptureVault(vault);
    expect(await code(setProjectStatus(ctx, "nowhere", "done", "x"))).toBe("VAULT_FILE_NOT_FOUND");
    expect(await code(setProjectStatus(ctx, "harbor", "done", "  "))).toBe("VAULT_DATA_INVALID");
  });
});

describe("readDateText", () => {
  it("reads past and future dates in English and Arabic", async () => {
    const ctx = await loadCaptureVault(vault);
    expect(readDateText(ctx, "yesterday 3pm", "past", captured)).toEqual({
      date: "2026-12-02",
      time: "15:00",
    });
    expect(readDateText(ctx, "fri", "future", captured)).toEqual({ date: "2026-12-04" });
    expect(readDateText(ctx, "أمس", "past", captured)).toEqual({ date: "2026-12-02" });
  });

  it("reads nothing from empty text or words that are no date", async () => {
    const ctx = await loadCaptureVault(vault);
    expect(readDateText(ctx, "  ", "past", captured)).toBeUndefined();
    expect(readDateText(ctx, "banana", "future", captured)).toBeUndefined();
  });
});
