import { describe, expect, it } from "vitest";
import { EntryFrontmatter } from "./entry.js";

const minimal = {
  v: 1,
  id: "01JE9D5F6G7H8J9K0M1N2P3Q4R",
  type: "update",
  occurred: "2026-12-02T18:00:00+03:00",
  created: "2026-12-02T18:00:05+03:00",
  source: "quick",
};

const full = {
  ...minimal,
  type: "action",
  project: "atlas",
  edited: "2026-12-03T09:00:00+03:00",
  people: ["omar"],
  owner: "omar",
  due: "2026-12-03",
  meeting: "01JE1M2N3P4Q5R6S7T8V9W0X1Y",
  tags: ["payments", "q1"],
  source: "mom",
  parse: { by: "llm", model: "example-model", confidence: 0.82, reviewed: false },
};

function issues(input: unknown): string[] {
  const result = EntryFrontmatter.safeParse(input);
  return result.success ? [] : result.error.issues.map((i) => i.path.join("."));
}

describe("EntryFrontmatter", () => {
  it("accepts the minimal entry (Inbox, no optional keys)", () => {
    expect(issues(minimal)).toEqual([]);
  });

  it("accepts every known key", () => {
    expect(issues(full)).toEqual([]);
  });

  it.each(["v", "id", "type", "occurred", "created", "source"])("requires %s", (key) => {
    const { [key as keyof typeof minimal]: _dropped, ...rest } = minimal;
    expect(issues(rest)).toEqual([key]);
  });

  it.each([
    ["v", 2],
    ["v", "1"],
    ["id", "not-a-ulid"],
    ["type", ""],
    ["project", "Atlas"],
    ["occurred", "2026-12-02 18:00"],
    ["created", "2026-12-02T18:00:05"],
    ["edited", "today"],
    ["people", "sara"],
    ["people", ["Sara"]],
    ["owner", "@omar"],
    ["due", "3/12"],
    ["resolves", "01je8zk3qf7y2m4n6p8r0t2v4w"],
    ["meeting", 42],
    ["tags", ["API"]],
    ["source", "email"],
    ["parse", { by: "guess", reviewed: true }],
    ["parse", { by: "llm" }],
    ["parse", { by: "llm", confidence: 1.5, reviewed: false }],
  ])("rejects %s: %j", (key, value) => {
    const found = issues({ ...minimal, [key]: value });
    expect(found.length).toBeGreaterThan(0);
    expect(found.map((path) => path.split(".")[0])).toEqual(found.map(() => key));
  });

  it("treats an empty optional key (YAML null) as absent", () => {
    const parsed = EntryFrontmatter.parse({ ...minimal, project: null, tags: null, due: null });
    expect(parsed).toEqual(minimal);
  });

  it("does not treat an empty required key as absent", () => {
    expect(issues({ ...minimal, type: null })).toEqual(["type"]);
  });

  describe("system types", () => {
    it("a status entry needs a status", () => {
      expect(issues({ ...minimal, type: "status" })).toEqual(["status"]);
      expect(issues({ ...minimal, type: "status", status: "at-risk" })).toEqual([]);
    });

    it.each(["on-track", "at-risk", "blocked", "paused", "done"])("status %s is allowed", (s) => {
      expect(issues({ ...minimal, type: "status", status: s })).toEqual([]);
    });

    it("rejects an unknown status value", () => {
      expect(issues({ ...minimal, type: "status", status: "green" })).toEqual(["status"]);
    });

    it("only status entries carry a status", () => {
      expect(issues({ ...minimal, status: "done" })).toEqual(["status"]);
    });

    it("a resolution entry needs resolves", () => {
      expect(issues({ ...minimal, type: "resolution" })).toEqual(["resolves"]);
      expect(
        issues({ ...minimal, type: "resolution", resolves: "01JE1M2N5K6M7N8P9Q0R1S2T3V" }),
      ).toEqual([]);
    });

    it("an entry cannot resolve itself", () => {
      expect(issues({ ...minimal, type: "resolution", resolves: minimal.id })).toEqual([
        "resolves",
      ]);
    });
  });

  it("keeps unknown keys, including inside parse", () => {
    const input = {
      ...minimal,
      aliases: ["from obsidian"],
      "x-sync": { rev: 3 },
      parse: { by: "user", reviewed: true, note: "kept" },
    };
    expect(EntryFrontmatter.parse(input)).toEqual(input);
  });

  it("keeps the text of timestamps exactly, offset included", () => {
    const parsed = EntryFrontmatter.parse({ ...minimal, occurred: "2026-12-02T14:20:00-05:30" });
    expect(parsed.occurred).toBe("2026-12-02T14:20:00-05:30");
  });

  it("does not depend on types.yaml: any type key is accepted here", () => {
    expect(issues({ ...minimal, type: "custom-type" })).toEqual([]);
  });
});
