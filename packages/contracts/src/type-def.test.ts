import { describe, expect, it } from "vitest";
import { TypeDef, TypesFile } from "./type-def.js";

const blocker = {
  key: "blocker",
  label: "Blocker",
  label_ar: "عائق",
  letter: "b",
  loop: true,
  keywords: ["blocked", "متوقف"],
  fields: [],
};

function issues(input: unknown): string[] {
  const result = TypeDef.safeParse(input);
  return result.success ? [] : result.error.issues.map((i) => i.path.join("."));
}

describe("TypeDef", () => {
  it("accepts the VAULT_FORMAT.md example", () => {
    expect(issues(blocker)).toEqual([]);
  });

  it("keywords and fields are optional", () => {
    const { keywords: _k, fields: _f, ...rest } = blocker;
    expect(issues(rest)).toEqual([]);
  });

  it.each(["key", "label", "label_ar", "letter", "loop"])("requires %s", (key) => {
    const { [key as keyof typeof blocker]: _dropped, ...rest } = blocker;
    expect(issues(rest)).toEqual([key]);
  });

  it.each([
    ["key", "Blocker"],
    ["key", "1st"],
    ["key", "status"],
    ["key", "resolution"],
    ["label", ""],
    ["label_ar", ""],
    ["letter", "B"],
    ["letter", "bl"],
    ["letter", "ع"],
    ["loop", "yes"],
    ["keywords", "blocked"],
    ["fields", ["owner", "priority"]],
    ["fields", ["due", "due"]],
  ])("rejects %s: %j", (key, value) => {
    expect(issues({ ...blocker, [key]: value })[0]?.split(".")[0]).toBe(key);
  });

  it("accepts fields owner and due", () => {
    expect(issues({ ...blocker, fields: ["owner", "due"] })).toEqual([]);
  });

  it("keeps unknown keys", () => {
    const input = { ...blocker, color: "red" };
    expect(TypeDef.parse(input)).toEqual(input);
  });
});

describe("TypesFile", () => {
  const update = { key: "update", label: "Update", label_ar: "تحديث", letter: "u", loop: false };

  it("accepts distinct keys and letters", () => {
    expect(TypesFile.safeParse([update, blocker]).success).toBe(true);
  });

  it("rejects a repeated key", () => {
    const result = TypesFile.safeParse([update, blocker, { ...blocker, letter: "x" }]);
    expect(result.error?.issues.map((i) => i.path)).toEqual([[2, "key"]]);
  });

  it("rejects a repeated letter", () => {
    const result = TypesFile.safeParse([update, blocker, { ...update, key: "upkeep" }]);
    expect(result.error?.issues.map((i) => i.path)).toEqual([[2, "letter"]]);
  });
});
