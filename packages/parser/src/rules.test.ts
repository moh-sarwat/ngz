import { describe, expect, it } from "vitest";
import { createRules, type RuleContext, type RuleResult, withinOneEdit } from "./rules.js";

// Fictional vault, matching examples/vault/.
const context: RuleContext = {
  projects: [
    {
      slug: "atlas",
      name: "Atlas checkout redesign",
      aliases: ["atlas", "checkout", "new checkout", "الدفع الجديد", "أطلس"],
    },
    { slug: "harbor", name: "Harbor partner integration", aliases: ["harbor", "partner api"] },
    // "harbor" as an alias of a second project: the slug still wins. "shared" is ambiguous.
    { slug: "dock", name: "Dock", aliases: ["harbor", "shared"] },
    { slug: "pier", name: "Pier", aliases: ["shared"] },
    // Two names one letter apart, so a near miss between them suggests neither.
    { slug: "alpha", name: "Alpha", aliases: ["mango"] },
    { slug: "beta", name: "Beta", aliases: ["mange"] },
  ],
  types: [
    { key: "blocker", keywords: ["blocked", "stuck", "can't proceed", "متوقف"] },
    { key: "decision", keywords: ["decided", "agreed", "approved", "تقرر"] },
    { key: "risk", keywords: ["risk", "might slip", "concern"] },
    { key: "waiting", keywords: ["waiting for", "pending from"] },
    { key: "note" },
  ],
};
const rulesAt = createRules(context);
// Thursday 3 December 2026, 10:00 local time: every date below is read from here.
const NOW = new Date(2026, 11, 3, 10, 0);
const rules = (text: string) => rulesAt(text, NOW);
const fields = ({ matches: _, ...rest }: RuleResult) => rest;

describe("withinOneEdit", () => {
  it.each([
    ["atlas", "atlas", true],
    ["atlsa", "atlas", true], // swapped
    ["atlas", "atlass", true], // added
    ["atls", "atlas", true], // removed
    ["atlbs", "atlas", true], // changed
    ["altsa", "atlas", false],
    ["harbour", "harbor", true],
    ["harder", "harbor", false],
    ["", "a", true],
  ])("%s ~ %s: %s", (a, b, expected) => {
    expect(withinOneEdit(a, b)).toBe(expected);
    expect(withinOneEdit(b, a)).toBe(expected);
  });
});

describe("projects named in the sentence", () => {
  it.each([
    // [text, project expected]
    ["atlas payment page is live", "atlas"],
    ["the Atlas page is live", "atlas"],
    ["new checkout is live", "atlas"],
    ["the new-checkout flow", "atlas"],
    ["Atlas checkout redesign kicked off", "atlas"],
    ["partner API keys rotated", "harbor"],
    ["harbor keys rotated", "harbor"], // a slug beats dock's alias
    ["dock is quiet", "dock"],
    ["الدفع الجديد جاهز", "atlas"],
    ["دفع جديد جاهز", "atlas"], // the article is optional on both sides
    ["تأخر بالدفع الجديد", "atlas"],
    ["وأطلس جاهز", "atlas"], // a joined و
    ["لأطلس", "atlas"], // a joined ل
    ["ATLAS!", "atlas"],
    ["(atlas)", "atlas"],
    ["atlas and the atlas team", "atlas"], // one project named twice
  ])("%s → %s", (text, project) => {
    expect(rules(text).project).toBe(project);
  });

  it.each([
    ["harbor and atlas both affected", "two projects named"],
    ["shared drive is full", "an alias two projects share"],
    ["atlases are heavy", "not a whole word"],
    ["checkouts", "not a whole word, and only a suggestion"],
    ["@atlas said hi", "an @mention is a person"],
    ["met @atlas-team", "an @mention with a hyphen"],
    ["nothing to see here", "no name at all"],
    ["", "empty text"],
  ])("%s → no project (%s)", (text) => {
    expect(rules(text).project).toBeUndefined();
  });

  it("reports where each name is", () => {
    const text = "the new checkout and harbor";
    const found = rules(text).matches.filter((m) => m.kind === "project");
    expect(found.map((m) => [text.slice(m.start, m.end), m.value])).toEqual([
      ["new checkout", "atlas"],
      ["harbor", "harbor"],
    ]);
  });
});

describe("near misses suggest, never set (ADR-0012 §1)", () => {
  it.each([
    ["atlsa launch slipped", "atlas", "atlsa"],
    ["harbour keys", "harbor", "harbour"],
    ["the new chekout flow", "atlas", "new chekout"],
    ["الدفع الجدبد جاهز", "atlas", "الدفع الجدبد"],
  ])("%s suggests %s", (text, slug, words) => {
    const r = rules(text);
    expect(r.project).toBeUndefined();
    expect(r.suggestion).toBe(slug);
    const m = r.matches.find((x) => x.kind === "suggestion");
    expect(m && text.slice(m.start, m.end)).toBe(words);
  });

  it.each([
    ["dok is quiet", "names under five letters are never guessed"],
    ["the mangi tree", "one letter off two projects"],
    ["atlas and atlsa", "a project is already named exactly"],
    ["atlsa and harbour", "near two different projects"],
    ["harder work", "two letters off"],
  ])("%s → no suggestion (%s)", (text) => {
    expect(rules(text).suggestion).toBeUndefined();
  });
});

describe("type keywords", () => {
  it.each([
    ["payments blocked by legal", "blocker"],
    ["we are Stuck on review", "blocker"],
    ["we can't proceed without keys", "blocker"],
    ["we can’t proceed without keys", "blocker"], // curly apostrophe
    ["decided to ship Friday", "decision"],
    ["the date might slip", "risk"],
    ["waiting for the API keys", "waiting"],
    ["العمل متوقف", "blocker"],
    ["تقرر الإطلاق", "decision"],
    ["blocked, still blocked", "blocker"], // one type twice
  ])("%s → %s", (text, type) => {
    expect(rules(text).type).toBe(type);
  });

  it.each([
    ["decided to pause, blocked by legal", "two types"],
    ["unblocked now", "not a whole word"],
    ["slip might happen", "words of a keyword out of order"],
    ["@stuck is on leave", "an @mention"],
    ["just a note", "a type name is not a keyword"],
  ])("%s → no type (%s)", (text) => {
    expect(rules(text).type).toBeUndefined();
  });

  it("reports every keyword found, even when they disagree", () => {
    const r = rules("decided to pause, blocked by legal");
    expect(r.matches.filter((m) => m.kind === "type").map((m) => m.value)).toEqual([
      "decision",
      "blocker",
    ]);
  });
});

describe("dates in the sentence (ADR-0010 §6, ADR-0012 §3)", () => {
  it.each([
    // [text, when expected, the date words]
    ["met Sara yesterday", { date: "2026-12-02" }, "yesterday"],
    ["met Sara yesterday at 3pm", { date: "2026-12-02", time: "15:00" }, "yesterday at 3pm"],
    ["blocked since yesterday.", { date: "2026-12-02" }, "yesterday"],
    ["went live 2 days ago", { date: "2026-12-01" }, "2 days ago"],
    ["went live two weeks ago", { date: "2026-11-19" }, "two weeks ago"],
    ["a week ago it broke", { date: "2026-11-26" }, "a week ago"],
    ["spoke last Tuesday", { date: "2026-12-01" }, "last Tuesday"],
    ["shipped last week", { date: "2026-11-26" }, "last week"],
    ["كلمت سارة أمس", { date: "2026-12-02" }, "أمس"],
    ["اجتمعنا أول أمس", { date: "2026-12-01" }, "أول أمس"],
    ["اجتمعنا قبل يومين", { date: "2026-12-01" }, "قبل يومين"],
    ["اجتمعنا يوم الاثنين الماضي", { date: "2026-11-30" }, "يوم الاثنين الماضي"],
    ["متوقف من الأسبوع الماضي", { date: "2026-11-26" }, "الأسبوع الماضي"],
    ["اجتمعنا قبل ٣ أيام", { date: "2026-11-30" }, "قبل ٣ أيام"],
  ])("%s → occurred %o", (text, when, words) => {
    const r = rules(text);
    expect(r.when).toEqual(when);
    const m = r.matches.find((x) => x.kind === "when");
    expect(m && text.slice(m.start, m.end)).toBe(words);
  });

  it.each([
    ["spoke on Monday", "a bare weekday"],
    ["call on 28/11 went well", "a bare numeric date"],
    ["met today", "today is not past"],
    ["next week we ship", "ahead, not past"],
    ["see you tomorrow", "ahead, not past"],
    ["the last time we met", "'last' without a date"],
    ["version 2 days", "no 'ago'"],
    ["met yesterday, and 3 days ago", "two different dates"],
  ])("%s → no occurred (%s)", (text) => {
    expect(rules(text).when).toBeUndefined();
  });

  it.each([
    // [text, due expected, the date words]
    ["send the contract by Thursday", "2026-12-03", "by Thursday"],
    ["send the contract by Friday", "2026-12-04", "by Friday"],
    ["report due on 15/12", "2026-12-15", "due on 15/12"],
    ["report due next week", "2026-12-12", "due next week"],
    ["finish before tomorrow", "2026-12-04", "before tomorrow"],
    ["hold until Sunday", "2026-12-06", "until Sunday"],
    ["by Friday 5pm", "2026-12-04", "by Friday"], // a due date has no time
    ["قدم العقد بحلول الخميس", "2026-12-03", "بحلول الخميس"],
    ["قبل الأحد", "2026-12-06", "قبل الأحد"],
    ["حتى الأسبوع القادم", "2026-12-12", "حتى الأسبوع القادم"],
  ])("%s → due %s", (text, due, words) => {
    const r = rules(text);
    expect(r.due).toBe(due);
    const m = r.matches.find((x) => x.kind === "due");
    expect(m && text.slice(m.start, m.end)).toBe(words);
  });

  it.each([
    ["call Sara Thursday", "no cue word"],
    ["blocked by legal", "no date after the cue"],
    ["by 3pm", "a time is not a due date"],
    ["by, Thursday", "punctuation between the cue and the date"],
    ["by Friday or by Monday", "two different dates"],
    ["قبل يومين", "a past phrase, not a deadline"],
  ])("%s → no due (%s)", (text) => {
    expect(rules(text).due).toBeUndefined();
  });
});

describe("everything at once", () => {
  it("reads project, type and date from one sentence, in order", () => {
    const text = "atlas payment page blocked by legal since yesterday";
    const r = rules(text);
    expect(fields(r)).toEqual({
      project: "atlas",
      type: "blocker",
      when: { date: "2026-12-02" },
    });
    expect(r.matches.map((m) => [m.kind, text.slice(m.start, m.end)])).toEqual([
      ["project", "atlas"],
      ["type", "blocked"],
      ["when", "yesterday"],
    ]);
  });

  it("reads Arabic the same way", () => {
    expect(fields(rules("الدفع الجديد متوقف من الأسبوع الماضي"))).toEqual({
      project: "atlas",
      type: "blocker",
      when: { date: "2026-11-26" },
    });
  });

  it("works with an empty vault", () => {
    const empty = createRules({ projects: [], types: [] });
    expect(fields(empty("atlas blocked yesterday", NOW))).toEqual({
      when: { date: "2026-12-02" },
    });
  });
});
