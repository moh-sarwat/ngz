import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isSlug, suggestSlug } from "./slug.js";

describe("suggestSlug", () => {
  it.each([
    ["Atlas launch", "atlas-launch"],
    ["  Atlas   launch  ", "atlas-launch"],
    ["Q3 Budget (draft)", "q3-budget-draft"],
    ["Café Nüremberg", "cafe-nuremberg"],
    ["ATLAS", "atlas"],
    ["--x--", "x"],
    ["", ""],
    ["!!!", ""],
  ])("fills in %j as %j", (name, slug) => {
    expect(suggestSlug(name)).toBe(slug);
  });

  it.each([["أطلس"], ["Atlas أطلس"], ["Проект"], ["プロジェクト"]])(
    "leaves %j empty, for the user to type",
    (name) => {
      expect(suggestSlug(name)).toBe("");
    },
  );

  it("cuts a long name at a word, within 40 characters", () => {
    const slug = suggestSlug("The very long name of a project that goes on and on");
    expect(slug).toBe("the-very-long-name-of-a-project-that");
    expect(isSlug(slug)).toBe(true);
  });

  it("cuts one long word at 40 characters", () => {
    expect(suggestSlug("a".repeat(50))).toBe("a".repeat(40));
  });

  it("gives a usable slug or nothing, for any name", () => {
    fc.assert(
      fc.property(fc.string(), (name) => {
        const slug = suggestSlug(name);
        expect(slug === "" || isSlug(slug)).toBe(true);
      }),
    );
  });
});
