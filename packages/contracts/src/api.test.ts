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
