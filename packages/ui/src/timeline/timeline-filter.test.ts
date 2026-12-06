import type { TodayEntry, Vocabulary } from "@ngz/contracts";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { tokenAt } from "../capture/suggestions.js";
import { filterWords, isEmptyFilter, matchesFilter, readFilter } from "./timeline-filter.js";

const WORDS: Vocabulary = {
  projects: [
    { slug: "atlas", name: "Atlas Migration", aliases: ["atl2"] },
    { slug: "harbor", name: "ميناء", aliases: [] },
  ],
  types: [
    { key: "decision", label: "Decision", labelAr: "قرار", letter: "d", loop: false, due: false },
    { key: "blocker", label: "Blocker", labelAr: "عائق", letter: "b", loop: true, due: false },
  ],
  people: [{ handle: "sara", name: "Sara Ali", aliases: ["سارة"] }],
};

const entry = (over: Partial<TodayEntry> = {}): TodayEntry => ({
  path: "entries/2026/12/e1.md",
  id: "01JF0001000000000000000000",
  type: "note",
  occurred: "2026-12-04T09:30:00+03:00",
  created: "2026-12-04T09:31:00+03:00",
  people: [],
  tags: [],
  body: "x\n",
  typeLabel: { label: "Note", labelAr: "ملاحظة" },
  open: false,
  ...over,
});

const sets = (text: string, words: Vocabulary = WORDS) => {
  const { filter } = readFilter(text, words);
  return { projects: [...filter.projects], types: [...filter.types], people: [...filter.people] };
};

describe("readFilter", () => {
  it("reads each kind of token by its slug, handle or key", () => {
    expect(sets("#atlas !decision @sara")).toEqual({
      projects: ["atlas"],
      types: ["decision"],
      people: ["sara"],
    });
  });

  it("knows aliases, names, type letters and Arabic labels, ignoring case and marks", () => {
    expect(sets("#ATL2 #ميناء !d !عائق @سارة")).toEqual({
      projects: ["atlas", "harbor"],
      types: ["decision", "blocker"],
      people: ["sara"],
    });
    expect(sets("!قَرار").types).toEqual(["decision"]);
  });

  it("leaves out what it can't use and names it, plain words in one note", () => {
    const { filter, notes } = readFilter("#nosuch vendor !zzz call @nobody #atlas", WORDS);
    expect([...filter.projects]).toEqual(["atlas"]);
    expect(filter.types.size + filter.people.size).toBe(0);
    expect(notes).toEqual([
      { kind: "project", raw: "#nosuch" },
      { kind: "type", raw: "!zzz" },
      { kind: "person", raw: "@nobody" },
      { kind: "words", raw: "vendor call" },
    ]);
  });

  it("doesn't note the token being typed, nor a sign alone", () => {
    const text = "!decision #atl";
    const typing = tokenAt(text, text.length);
    expect(readFilter(text, WORDS, typing).notes).toEqual([]);
    expect(readFilter("# ! @", WORDS).notes).toEqual([]);
    // Typed whole, it applies even while the cursor is in it.
    const whole = "#atlas";
    expect([...readFilter(whole, WORDS, tokenAt(whole, 6)).filter.projects]).toEqual(["atlas"]);
  });

  it("an empty box filters nothing", () => {
    expect(isEmptyFilter(readFilter("  ", WORDS).filter)).toBe(true);
  });
});

describe("matchesFilter", () => {
  const f = (text: string) => readFilter(text, WORDS).filter;

  it("any of one kind, all of different kinds", () => {
    const a = entry({ project: "atlas", type: "decision" });
    const h = entry({ project: "harbor", type: "decision" });
    const inbox = entry({ type: "decision" });
    expect([a, h, inbox].map((e) => matchesFilter(e, f("#atlas #harbor")))).toEqual([
      true,
      true,
      false,
    ]);
    expect([a, h].map((e) => matchesFilter(e, f("#atlas !decision")))).toEqual([true, false]);
    expect(matchesFilter(a, f("#atlas !blocker"))).toBe(false);
  });

  it("a person matches as one of the people or as the owner", () => {
    expect(matchesFilter(entry({ people: ["sara"] }), f("@sara"))).toBe(true);
    expect(matchesFilter(entry({ owner: "sara" }), f("@sara"))).toBe(true);
    expect(matchesFilter(entry({ people: ["omar"] }), f("@sara"))).toBe(false);
  });

  it("the empty filter lets everything through", () => {
    fc.assert(
      fc.property(fc.option(fc.constantFrom("atlas", "harbor"), { nil: undefined }), (project) =>
        matchesFilter(entry(project === undefined ? {} : { project }), f("")),
      ),
    );
  });
});

describe("filterWords", () => {
  it("adds what entries use and the vocabulary lacks: archived projects, system types, people", () => {
    const words = filterWords(WORDS, [
      entry({ project: "old-site" }),
      entry({ type: "status", typeLabel: { label: "Status", labelAr: "حالة" } }),
      entry({ people: ["omar"], owner: "sara" }),
    ]);
    expect(sets("#old-site !status !حالة @omar", words)).toEqual({
      projects: ["old-site"],
      types: ["status"],
      people: ["omar"],
    });
    // The vocabulary's own come first, and are not repeated.
    expect(words.people.map((p) => p.handle)).toEqual(["sara", "omar"]);
    expect(words.types.at(-1)?.letter).toBe("");
  });

  it("works before the vocabulary is read", () => {
    expect(filterWords(undefined, [entry({ project: "atlas" })]).projects).toEqual([
      { slug: "atlas", name: "atlas", aliases: [] },
    ]);
  });
});
