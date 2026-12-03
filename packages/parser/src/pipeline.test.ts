import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createParser, type ParseContext, type ParseResult } from "./pipeline.js";

// Fictional vault, matching examples/vault/.
const context: ParseContext = {
  projects: [
    { slug: "atlas", name: "Atlas", aliases: ["checkout", "الدفع الجديد"] },
    { slug: "harbor", name: "Harbor", aliases: ["partner api"] },
  ],
  types: [
    { key: "update", label: "Update", label_ar: "تحديث", letter: "u" },
    {
      key: "blocker",
      label: "Blocker",
      label_ar: "عائق",
      letter: "b",
      keywords: ["blocked", "متوقف"],
    },
    {
      key: "decision",
      label: "Decision",
      label_ar: "قرار",
      letter: "d",
      keywords: ["decided", "تقرر"],
    },
    { key: "action", label: "Action", label_ar: "إجراء", letter: "a", fields: ["owner", "due"] },
    {
      key: "waiting",
      label: "Waiting on",
      label_ar: "بانتظار",
      letter: "w",
      fields: ["owner", "due"],
      keywords: ["waiting for"],
    },
  ],
  people: [
    { handle: "sara", aliases: ["سارة"] },
    { handle: "omar", aliases: [] },
  ],
};
const parseAt = createParser(context);
// Thursday 3 December 2026, 10:00 local time.
const NOW = new Date(2026, 11, 3, 10, 0);
const parse = (text: string) => parseAt(text, NOW);
const fields = ({ tokens: _t, rules: _r, ...rest }: ParseResult) => rest;

describe("merge: typed beats rules", () => {
  it.each([
    // [input, fields expected]
    [
      "atlas payment page blocked since yesterday",
      {
        text: "atlas payment page blocked since yesterday",
        project: "atlas",
        type: "blocker",
        when: { date: "2026-12-02" },
        people: [],
        tags: [],
        sources: { project: "rules", type: "rules", when: "rules" },
        by: "rules",
      },
    ],
    [
      "#harbor atlas payment page blocked",
      {
        text: "atlas payment page blocked",
        project: "harbor",
        type: "blocker",
        people: [],
        tags: [],
        sources: { project: "tokens", type: "rules" },
        by: "rules",
      },
    ],
    [
      "!d atlas blocked ^28/11 yesterday",
      {
        text: "atlas blocked yesterday",
        project: "atlas",
        type: "decision",
        when: { date: "2026-11-28" },
        people: [],
        tags: [],
        sources: { project: "rules", type: "tokens", when: "tokens" },
        by: "rules",
      },
    ],
    [
      "#atlas !u copy fixed +ux",
      {
        text: "copy fixed",
        project: "atlas",
        type: "update",
        people: [],
        tags: ["ux"],
        sources: { project: "tokens", type: "tokens" },
        by: "tokens",
      },
    ],
    ["nothing here", { text: "nothing here", people: [], tags: [], sources: {}, by: "tokens" }],
  ])("%s", (input, expected) => {
    expect(fields(parse(input))).toEqual(expected);
  });
});

describe("due dates and owners follow the type", () => {
  it("a deadline in the sentence sets due on an action", () => {
    const r = parse("!a @sara send the contract by Friday");
    expect(r.due).toBe("2026-12-04");
    expect(r.sources.due).toBe("rules");
    expect(r.owner).toBe("sara");
    expect(r.text).toBe("@sara send the contract by Friday"); // the words stay
  });

  it("a type found by keyword counts too", () => {
    const r = parse("waiting for @omar to sign by Friday");
    expect(r.type).toBe("waiting");
    expect(r.due).toBe("2026-12-04");
    expect(r.owner).toBe("omar");
  });

  it("a deadline in the sentence is ignored on a type without due", () => {
    const r = parse("!u contract sent, review by Friday");
    expect(r.due).toBeUndefined();
    expect(r.rules.some((m) => m.kind === "due")).toBe(true); // still reported
  });

  it("a deadline in the sentence is ignored while the type is unknown", () => {
    expect(parse("send the contract by Friday").due).toBeUndefined();
  });

  it("a typed due: beats the sentence", () => {
    const r = parse("!a send the contract by Friday due:mon");
    expect(r.due).toBe("2026-12-07");
    expect(r.sources.due).toBe("tokens");
  });

  it("a typed due: on a type without due stays in the text (ADR-0016)", () => {
    const r = parse("!u kickoff done due:fri, next up review");
    expect(r.type).toBe("update");
    expect(r.due).toBeUndefined();
    expect(r.sources.due).toBeUndefined();
    expect(r.text).toBe("kickoff done due:fri, next up review");
    expect(r.tokens.find((t) => t.kind === "due")).toMatchObject({ used: false });
    expect(r.tokens.find((t) => t.kind === "type")).toMatchObject({ used: true });
  });

  it("a typed due: with no type stays in the text", () => {
    const r = parse("#atlas call the vendor due:mon");
    expect(r).toMatchObject({ project: "atlas", text: "call the vendor due:mon" });
    expect(r.due).toBeUndefined();
  });

  it("a typed due: counts on a type found by keyword", () => {
    const r = parse("waiting for @omar to sign due:mon");
    expect(r).toMatchObject({
      type: "waiting",
      due: "2026-12-07",
      text: "waiting for @omar to sign",
    });
    expect(r.sources.due).toBe("tokens");
  });

  it("rule places match the text once due: stays in it", () => {
    const r = parse("due:mon decided on atlas");
    expect(r.type).toBe("decision");
    for (const m of r.rules) {
      expect(r.text.slice(m.start, m.end).toLowerCase()).toContain(
        m.kind === "type" ? "decided" : "atlas",
      );
    }
    expect(r.text).toBe("due:mon decided on atlas");
  });

  it("no owner on a type without one", () => {
    expect(parse("!d @sara agreed").owner).toBeUndefined();
  });
});

describe("near misses", () => {
  it("suggest a project without setting it", () => {
    const r = parse("atlsa launch slipped");
    expect(r.project).toBeUndefined();
    expect(r.suggestion).toBe("atlas");
    expect(r.by).toBe("tokens");
  });

  it("an unknown #name still gets a suggestion, and stays in the text", () => {
    const r = parse("#atlsa launch slipped");
    expect(r.text).toBe("#atlsa launch slipped");
    expect(r.suggestion).toBe("atlas");
  });

  it("no suggestion once a project is set", () => {
    expect(parse("#harbor atlsa launch").suggestion).toBeUndefined();
  });
});

describe("Arabic", () => {
  it("reads project, type and date", () => {
    expect(fields(parse("الدفع الجديد متوقف من أمس"))).toMatchObject({
      project: "atlas",
      type: "blocker",
      when: { date: "2026-12-02" },
    });
  });

  it("a deadline on an Arabic action", () => {
    const r = parse("!إجراء @سارة ترسل العقد بحلول الأحد");
    expect(r).toMatchObject({ type: "action", owner: "sara", due: "2026-12-06" });
  });
});

describe("properties", () => {
  const piece = fc.constantFrom(
    "atlas",
    "checkout",
    "harbor",
    "الدفع الجديد",
    "atlsa",
    "blocked",
    "decided",
    "متوقف",
    "waiting for",
    "yesterday",
    "2 days ago",
    "أمس",
    "by Friday",
    "بحلول الخميس",
    "@sara",
    "word",
    "كلمة",
    ",",
  );
  const sentence = fc.array(piece, { maxLength: 10 }).map((p) => p.join(" "));
  const typed = fc.record({
    project: fc.constantFrom(undefined, "#atlas", "#harbor"),
    type: fc.constantFrom(undefined, "!a", "!d", "!u"),
    when: fc.constantFrom(undefined, "^28/11", "^-3d"),
    due: fc.constantFrom(undefined, "due:mon"),
  });

  it("a typed field is never changed by the rules", () => {
    fc.assert(
      fc.property(sentence, typed, (text, t) => {
        const input = [t.project, t.type, t.when, t.due, text].filter(Boolean).join(" ");
        const r = parse(input);
        if (t.project) expect(r.project).toBe(t.project.slice(1));
        if (t.type) {
          expect(r.type).toBe({ "!a": "action", "!d": "decision", "!u": "update" }[t.type]);
        }
        if (t.when) {
          expect(r.when).toEqual({ date: t.when === "^28/11" ? "2026-11-28" : "2026-11-30" });
        }
        // A typed due: counts only on a type with a due date; otherwise it stays in the text.
        const hasDue = r.type === "action" || r.type === "waiting";
        if (t.due) expect(r.due).toBe(hasDue ? "2026-12-07" : undefined);
        if (t.due && !hasDue) expect(r.text).toContain("due:mon");
        if (r.due !== undefined) expect(hasDue).toBe(true);
        for (const key of ["project", "type", "when", "due"] as const) {
          if (r[key] === undefined) expect(r.sources[key]).toBeUndefined();
        }
      }),
    );
  });

  it("the rules never change the text the tokens stage left", () => {
    fc.assert(
      fc.property(sentence, (text) => {
        const r = parse(text);
        expect(r.text).toBe(text.trim());
        for (const m of r.rules) {
          expect(m.start).toBeGreaterThanOrEqual(0);
          expect(m.end).toBeLessThanOrEqual(r.text.length);
          expect(m.start).toBeLessThan(m.end);
        }
      }),
    );
  });
});
