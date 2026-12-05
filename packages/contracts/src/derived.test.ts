import { describe, expect, it } from "vitest";
import { DerivedStatus, EntrySummary, ProjectState } from "./derived.js";

const entry = {
  path: "entries/2026/12/a.md",
  id: "01JE8ZK3QF7Y2M4N6P8R0T2V4W",
  type: "status",
  project: "atlas",
  occurred: "2026-12-02T14:20:00+03:00",
  created: "2026-12-02T14:21:00+03:00",
  people: [],
  tags: [],
  body: "On track.",
};

describe("derived state shapes", () => {
  it("accepts an entry summary and rejects a bad id", () => {
    expect(EntrySummary.safeParse(entry).success).toBe(true);
    expect(EntrySummary.safeParse({ ...entry, id: "nope" }).success).toBe(false);
  });

  it("allows unset as a status but not a made-up one", () => {
    expect(DerivedStatus.safeParse("unset").success).toBe(true);
    expect(DerivedStatus.safeParse("at-risk").success).toBe(true);
    expect(DerivedStatus.safeParse("fine").success).toBe(false);
  });

  it("accepts a project with and without a status entry", () => {
    const project = { path: "projects/atlas.md", slug: "atlas", name: "Atlas", archived: false };
    expect(ProjectState.safeParse({ ...project, status: "unset" }).success).toBe(true);
    const set = { ...project, status: "on-track", statusEntry: entry };
    expect(ProjectState.safeParse(set).success).toBe(true);
  });
});
