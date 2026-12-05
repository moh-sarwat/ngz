import { describe, expect, it } from "vitest";
import {
  API_EVENTS,
  API_METHODS,
  ApiResult,
  apiCalls,
  apiEvents,
  isApiEvent,
  isApiMethod,
} from "./api.js";

describe("the API registry", () => {
  it("names calls and events as area.verb", () => {
    for (const name of [...API_METHODS, ...API_EVENTS]) expect(name).toMatch(/^[a-z]+\.[a-zA-Z]+$/);
  });

  it("takes an object as every call's input, so fields can be added later", () => {
    for (const method of API_METHODS) {
      expect(apiCalls[method].input.def.type).toBe("object");
    }
  });

  it("knows its own names and nothing inherited", () => {
    expect(isApiMethod("app.info")).toBe(true);
    expect(isApiEvent("vault.changed")).toBe(true);
    for (const name of ["toString", "constructor", "__proto__", "", 1, null]) {
      expect(isApiMethod(name)).toBe(false);
      expect(isApiEvent(name)).toBe(false);
    }
    expect(Object.keys(apiEvents)).toEqual(API_EVENTS);
  });
});

describe("ApiResult", () => {
  it("accepts a value or an error with a known code", () => {
    expect(ApiResult.safeParse({ ok: true, value: 1 }).success).toBe(true);
    const failure = { ok: false, error: { code: "API_INPUT_INVALID", message: "x" } };
    expect(ApiResult.safeParse(failure).success).toBe(true);
  });

  it("refuses unknown codes and extra fields", () => {
    expect(ApiResult.safeParse({ ok: false, error: { code: "NOPE", message: "" } }).success).toBe(
      false,
    );
    expect(ApiResult.safeParse({ ok: true, value: 1, stack: "..." }).success).toBe(false);
  });
});

describe("entry.update", () => {
  const input = apiCalls["entry.update"].input;
  const ok = { path: "entries/2026/12/2026-12-03T1014_note_01JF000000.md", hash: "abc", text: "x" };

  it("accepts an entry path inside the vault", () => {
    expect(input.safeParse(ok).success).toBe(true);
  });

  it.each([
    "projects/atlas.md",
    "entries/../ngz.yaml.md",
    "entries/2026/./x.md",
    "/entries/x.md",
    "entries\\2026\\x.md",
    "C:/entries/x.md",
    "entries/x.txt",
  ])("refuses %s", (path) => {
    expect(input.safeParse({ ...ok, path }).success).toBe(false);
  });

  it("refuses text with nothing but spaces", () => {
    expect(input.safeParse({ ...ok, text: " \n " }).success).toBe(false);
  });
});

describe("entry.read", () => {
  const input = apiCalls["entry.read"].input;

  it("takes an entry path inside the vault, and nothing else", () => {
    expect(input.safeParse({ path: "entries/2026/12/x.md" }).success).toBe(true);
    expect(input.safeParse({ path: "entries/../ngz.yaml.md" }).success).toBe(false);
    expect(input.safeParse({ path: "projects/atlas.md" }).success).toBe(false);
    expect(input.safeParse({ path: "entries/2026/12/x.md", hash: "a" }).success).toBe(false);
  });
});

describe("entry.change", () => {
  const input = apiCalls["entry.change"].input;
  const path = "entries/2026/12/x.md";

  it("takes one field: a type, a project or null, a due date or null, or when it happened", () => {
    for (const change of [
      { field: "type", type: "action" },
      { field: "project", project: "atlas" },
      { field: "project", project: null },
      { field: "due", due: "2026-12-10" },
      { field: "due", due: null },
      { field: "occurred", when: { date: "2026-12-01" } },
      { field: "occurred", when: { date: "2026-12-01", time: "15:30" } },
    ]) {
      expect(input.safeParse({ path, change }).success).toBe(true);
    }
  });

  it.each([
    { field: "type", type: "Not A Key" },
    { field: "project", project: "Has Spaces" },
    { field: "due", due: "fri" },
    { field: "occurred", when: { date: "2026-12-01", time: "25:00" } },
    { field: "owner", owner: "sara" },
    { field: "type", type: "note", project: "atlas" },
  ])("refuses %o", (change) => {
    expect(input.safeParse({ path, change }).success).toBe(false);
  });

  it("refuses a path outside entries/", () => {
    const change = { field: "type", type: "note" };
    expect(input.safeParse({ path: "projects/atlas.md", change }).success).toBe(false);
  });
});

describe("entry.resolve", () => {
  const input = apiCalls["entry.resolve"].input;

  it("needs text besides spaces", () => {
    expect(input.safeParse({ path: "entries/2026/12/x.md", text: "done" }).success).toBe(true);
    expect(input.safeParse({ path: "entries/2026/12/x.md", text: "  " }).success).toBe(false);
  });
});

describe("entry.trash", () => {
  const input = apiCalls["entry.trash"].input;

  it("takes an entry path inside the vault, never a project or a file outside entries/", () => {
    expect(input.safeParse({ path: "entries/2026/12/x.md" }).success).toBe(true);
    expect(input.safeParse({ path: "projects/atlas.md" }).success).toBe(false);
    expect(input.safeParse({ path: "entries/../ngz.yaml.md" }).success).toBe(false);
    expect(input.safeParse({ path: ".trash/entries/2026/12/x.md" }).success).toBe(false);
  });
});

describe("entry.undo", () => {
  const { input, output } = apiCalls["entry.undo"];

  it("takes nothing", () => {
    expect(input.safeParse({}).success).toBe(true);
    expect(input.safeParse({ path: "entries/2026/12/x.md" }).success).toBe(false);
  });

  it("says what it undid, or nothing when there was nothing to undo", () => {
    const path = "entries/2026/12/x.md";
    expect(output.safeParse({}).success).toBe(true);
    for (const undone of [
      { action: "trash", path },
      { action: "change", field: "due", path },
      { action: "edit", path },
      { action: "resolve", path },
    ]) {
      expect(output.safeParse({ undone }).success).toBe(true);
    }
    expect(output.safeParse({ undone: { action: "change", path } }).success).toBe(false);
    expect(output.safeParse({ undone: { action: "capture", path } }).success).toBe(false);
  });
});

describe("project.view", () => {
  const { input, output } = apiCalls["project.view"];

  it("takes a slug, never a path", () => {
    expect(input.safeParse({ slug: "atlas" }).success).toBe(true);
    for (const slug of ["../atlas", "projects/atlas.md", "Atlas", ""]) {
      expect(input.safeParse({ slug }).success).toBe(false);
    }
  });

  it("counts only types that have open loops", () => {
    const view = {
      project: { slug: "atlas", name: "Atlas", archived: false },
      status: "unset",
      loops: [{ type: "risk", label: "Risk", labelAr: "مخاطرة", count: 1 }],
      nextActions: [],
      decisions: [],
      timeline: [],
    };
    expect(output.safeParse(view).success).toBe(true);
    const none = { ...view, loops: [{ ...view.loops[0], count: 0 }] };
    expect(output.safeParse(none).success).toBe(false);
  });
});
