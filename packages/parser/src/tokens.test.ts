import { describe, expect, it } from "vitest";
import { createTokenizer, nameKey, type TokenContext } from "./tokens.js";

// Fictional vault, matching examples/vault/.
const context: TokenContext = {
  projects: [
    {
      slug: "atlas",
      name: "Atlas checkout redesign",
      aliases: ["atlas", "checkout", "new checkout", "الدفع الجديد"],
    },
    { slug: "harbor", name: "Harbor partner integration", aliases: ["harbor", "partner api"] },
    // "harbor" as an alias of a second project: the slug still wins.
    { slug: "dock", name: "Dock", aliases: ["harbor", "shared"] },
    { slug: "pier", name: "Pier", aliases: ["shared"] },
  ],
  types: [
    { key: "blocker", label: "Blocker", label_ar: "عائق", letter: "b" },
    { key: "decision", label: "Decision", label_ar: "قرار", letter: "d" },
    { key: "action", label: "Action", label_ar: "إجراء", letter: "a" },
    { key: "waiting", label: "Waiting on", label_ar: "بانتظار", letter: "w" },
  ],
  people: [
    { handle: "sara", aliases: ["سارة"] },
    { handle: "omar", aliases: [] },
  ],
};
const tokenizeAt = createTokenizer(context);
// Thursday 3 December 2026, 10:00 local time: every date below is read from here.
const NOW = new Date(2026, 11, 3, 10, 0);
const tokenize = (text: string) => tokenizeAt(text, NOW);

describe("nameKey", () => {
  it.each([
    ["Atlas", "atlas"],
    ["new checkout", "new-checkout"],
    ["new_checkout", "new-checkout"],
    ["الدفع الجديد", "الدفع-الجديد"],
    ["إجراء", "اجراء"],
    ["سارة", "ساره"],
    ["  -x- ", "x"],
  ])("%s → %s", (name, key) => expect(nameKey(name)).toBe(key));
});

describe("fields from tokens", () => {
  it.each([
    // [input, fields expected, text left]
    ["#atlas payment page is live", { project: "atlas" }, "payment page is live"],
    ["#Atlas payment page is live", { project: "atlas" }, "payment page is live"],
    ["#checkout ready", { project: "atlas" }, "ready"],
    ["#new-checkout ready", { project: "atlas" }, "ready"],
    ["#الدفع_الجديد جاهز", { project: "atlas" }, "جاهز"],
    ["#الدفع-الجديد جاهز", { project: "atlas" }, "جاهز"],
    ["#harbor API keys", { project: "harbor" }, "API keys"],
    ["!b legal review", { type: "blocker" }, "legal review"],
    ["!B legal review", { type: "blocker" }, "legal review"],
    ["!decision ship Friday", { type: "decision" }, "ship Friday"],
    ["!عائق مراجعة قانونية", { type: "blocker" }, "مراجعة قانونية"],
    ["!اجراء ارسال العقد", { type: "action" }, "ارسال العقد"],
    ["!status on track", { type: "status" }, "on track"],
    ["!resolution done", { type: "resolution" }, "done"],
    ["call @sara today", { people: ["sara"] }, "call @sara today"],
    ["call @Sara, then @omar.", { people: ["sara", "omar"] }, "call @Sara, then @omar."],
    ["اتصل ب @سارة", { people: ["sara"] }, "اتصل ب @سارة"],
    ["met @nadia", { people: ["nadia"] }, "met @nadia"],
    ["contract +legal +Q4-plan", { tags: ["legal", "q4-plan"] }, "contract"],
    ["^yesterday met vendor", { when: { date: "2026-12-02" } }, "met vendor"],
    ["^yesterday 3pm met Sara", { when: { date: "2026-12-02", time: "15:00" } }, "met Sara"],
    [
      "^امس الساعة ٣ مساءً قابلت سارة",
      { when: { date: "2026-12-02", time: "15:00" } },
      "قابلت سارة",
    ],
    ["^الثلاثاء وقعنا", { when: { date: "2026-12-01" } }, "وقعنا"],
    ["^28/11 signed", { when: { date: "2026-11-28" } }, "signed"],
    ["^-2d signed", { when: { date: "2026-12-01" } }, "signed"],
    ["send report due:thu", { due: "2026-12-03" }, "send report"],
    ["send report due:next week", { due: "2026-12-12" }, "send report"],
    ["call due:thu 5pm", { due: "2026-12-03" }, "call 5pm"],
    ["ارسل التقرير due:الخميس الجاي", { due: "2026-12-10" }, "ارسل التقرير"],
    ["send report due:15/12.", { due: "2026-12-15" }, "send report."],
    ["send report DUE:thu now", { due: "2026-12-03" }, "send report now"],
  ])("%s", (input, fields, text) => {
    const r = tokenize(input);
    expect(r).toMatchObject({ people: [], tags: [], ...fields, text });
  });

  it("reads every kind in one line, Arabic and English mixed", () => {
    const r = tokenize("#atlas !a @sara ترسل العقد due:thu +legal ^today");
    expect(r).toMatchObject({
      project: "atlas",
      type: "action",
      people: ["sara"],
      tags: ["legal"],
      due: "2026-12-03",
      when: { date: "2026-12-03" },
      text: "@sara ترسل العقد",
    });
    expect(r.tokens.map((t) => t.kind)).toEqual([
      "project",
      "type",
      "person",
      "due",
      "tag",
      "when",
    ]);
  });

  it("gives each token its place in the input", () => {
    const input = "fix #atlas now";
    const [t] = tokenize(input).tokens;
    expect(t).toEqual({
      kind: "project",
      raw: "#atlas",
      start: 4,
      end: 10,
      value: "atlas",
      used: true,
    });
    expect(input.slice(t?.start, t?.end)).toBe("#atlas");
  });

  it("lists each person and tag once", () => {
    const r = tokenize("@sara and @Sara and @سارة +x1 +X1");
    expect(r.people).toEqual(["sara"]);
    expect(r.tags).toEqual(["x1"]);
    expect(r.text).toBe("@sara and @Sara and @سارة");
  });
});

describe("nothing typed is lost (ADR-0010)", () => {
  it("keeps a date it cannot read in the text, with no value", () => {
    const r = tokenize("^someday due:31/11 met vendor");
    expect(r.when).toBeUndefined();
    expect(r.due).toBeUndefined();
    expect(r.text).toBe("^someday due:31/11 met vendor");
    expect(r.tokens).toEqual([
      { kind: "when", raw: "^someday", start: 0, end: 8, used: false },
      { kind: "due", raw: "due:31/11", start: 9, end: 18, used: false },
    ]);
  });

  it("gives a date token its date and the place of all its words", () => {
    const [t] = tokenize("^yesterday 3pm met").tokens;
    expect(t).toEqual({
      kind: "when",
      raw: "^yesterday 3pm",
      start: 0,
      end: 14,
      value: "2026-12-02T15:00",
      date: { date: "2026-12-02", time: "15:00" },
      used: true,
    });
  });

  it("keeps an unknown project or type in the text, with no value", () => {
    const r = tokenize("#zephyr !zzz kickoff");
    expect(r.project).toBeUndefined();
    expect(r.type).toBeUndefined();
    expect(r.text).toBe("#zephyr !zzz kickoff");
    expect(r.tokens).toEqual([
      { kind: "project", raw: "#zephyr", start: 0, end: 7, used: false },
      { kind: "type", raw: "!zzz", start: 8, end: 12, used: false },
    ]);
  });

  it("keeps an alias two projects share in the text", () => {
    const r = tokenize("#shared plan");
    expect(r.project).toBeUndefined();
    expect(r.text).toBe("#shared plan");
    // Marked ambiguous, so it is not offered as a new project (ADR-0023).
    expect(r.tokens).toEqual([
      { kind: "project", raw: "#shared", start: 0, end: 7, ambiguous: true, used: false },
    ]);
  });

  it("lets a slug win over another project's alias", () => {
    expect(tokenize("#harbor").project).toBe("harbor");
  });

  it("uses the first project, type and date; the later ones stay in the text", () => {
    const r = tokenize("#atlas #harbor !b !d ^today ^tue due:thu due:fri");
    expect(r).toMatchObject({
      project: "atlas",
      type: "blocker",
      when: { date: "2026-12-03" },
      due: "2026-12-03",
    });
    expect(r.text).toBe("#harbor !d ^tue due:fri");
  });
});

describe("what is not a token", () => {
  it.each([
    "mail omar@example.com",
    "see https://x.test/#atlas",
    "C# and C++ code",
    "great!b",
    "call +965 5555 1234",
    "price 5+x",
    "overdue:thu",
    "a lone # or ! or @ or + or ^",
    "`#atlas` in code",
    "\\#atlas escaped",
    "@ŝ? not a handle",
    "+خطة Arabic tag",
    "+legalخطة",
  ])("%s", (input) => {
    const r = tokenize(input);
    expect(r.tokens.filter((t) => t.used)).toEqual([]);
    expect(r.text).toBe(input.trim());
  });

  it("allows a token after opening punctuation", () => {
    expect(tokenize("(#atlas) done").project).toBe("atlas");
    expect(tokenize("«#atlas» تم").project).toBe("atlas");
  });
});

describe("text left after the tokens", () => {
  it.each([
    ["#atlas fixed", "fixed"],
    ["fixed #atlas", "fixed"],
    ["fixed #atlas today", "fixed today"],
    ["fixed  #atlas   today", "fixed  today"],
    ["fixed #atlas\nsecond line +x", "fixed\nsecond line"],
    ["line one\n#atlas line two", "line one\nline two"],
    ["#atlas", ""],
    ["done #atlas, then lunch", "done, then lunch"],
    ["تم #atlas، ثم الغداء", "تم، ثم الغداء"],
    ["keeps   inner  spaces #atlas", "keeps   inner  spaces"],
  ])("%j → %j", (input, text) => expect(tokenize(input).text).toBe(text));
});

describe("tokens run into other text", () => {
  it.each([
    ["#atlas#harbor", "#atlas#harbor"],
    ["#atlas@sara", "#atlas@sara"],
    ["+legal+x", "+legal+x"],
    ["!b^today", "!b^today"],
  ])("%s stays as typed", (input, text) => {
    const r = tokenize(input);
    expect(r.tokens.filter((t) => t.used)).toEqual([]);
    expect(r.text).toBe(text);
  });
});
