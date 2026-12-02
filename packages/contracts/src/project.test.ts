import { describe, expect, it } from "vitest";
import { ProjectFrontmatter } from "./project.js";

const minimal = { v: 1, slug: "atlas", name: "Atlas checkout redesign" };

function issues(input: unknown): string[] {
  const result = ProjectFrontmatter.safeParse(input);
  return result.success ? [] : result.error.issues.map((i) => i.path.join("."));
}

describe("ProjectFrontmatter", () => {
  it("accepts the minimal project", () => {
    expect(issues(minimal)).toEqual([]);
  });

  it("accepts every known key, with Arabic name and aliases", () => {
    expect(
      issues({
        ...minimal,
        name: "الدفع الجديد",
        aliases: ["atlas", "الدفع"],
        owner: "sara",
        archived: true,
      }),
    ).toEqual([]);
  });

  it.each(["v", "slug", "name"])("requires %s", (key) => {
    const { [key as keyof typeof minimal]: _dropped, ...rest } = minimal;
    expect(issues(rest)).toEqual([key]);
  });

  it.each([
    ["v", 2],
    ["slug", "Atlas"],
    ["slug", "a".repeat(41)],
    ["name", ""],
    ["aliases", "atlas"],
    ["aliases", [""]],
    ["owner", "Sara"],
    ["archived", "no"],
  ])("rejects %s: %j", (key, value) => {
    expect(issues({ ...minimal, [key]: value }).map((p) => p.split(".")[0])).toEqual([key]);
  });

  it("treats empty optional keys as absent", () => {
    expect(ProjectFrontmatter.parse({ ...minimal, owner: null, aliases: null })).toEqual(minimal);
  });

  it("keeps unknown keys", () => {
    const input = { ...minimal, color: "teal", cssclasses: ["wide"] };
    expect(ProjectFrontmatter.parse(input)).toEqual(input);
  });

  it("has no status key: project status is derived, and an unknown status key is just kept", () => {
    expect(ProjectFrontmatter.parse({ ...minimal, status: "done" })).toEqual({
      ...minimal,
      status: "done",
    });
  });
});
