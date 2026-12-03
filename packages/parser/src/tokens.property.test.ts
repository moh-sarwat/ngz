import fc from "fast-check";
import { expect, it } from "vitest";
import { createTokenizer } from "./tokens.js";

const tokenizeAt = createTokenizer({
  projects: [{ slug: "atlas", name: "Atlas", aliases: ["الدفع الجديد"] }],
  types: [{ key: "blocker", label: "Blocker", label_ar: "عائق", letter: "b" }],
  people: [{ handle: "sara", aliases: ["سارة"] }],
});
const NOW = new Date(2026, 11, 3, 10, 0);
const tokenize = (text: string) => tokenizeAt(text, NOW);

// Text built from token-like pieces, words in both scripts, spaces and punctuation.
const piece = fc.constantFrom(
  "#atlas",
  "#الدفع_الجديد",
  "#nope",
  "!b",
  "!عائق",
  "!x",
  "@sara",
  "@سارة",
  "@new",
  "@",
  "+legal",
  "+1",
  "^today",
  "^28/11",
  "^yesterday 3pm",
  "^امس",
  "^31/11",
  "due:thu",
  "due:next week",
  "3pm",
  "tue",
  "due:",
  "^",
  "word",
  "كلمة",
  " ",
  "  ",
  "\n",
  ".",
  ",",
  "،",
  "(",
  ")",
  "#",
  "!",
  "+",
  "a@b",
  "x#y",
);
const text = fc
  .array(fc.oneof(piece, fc.string({ maxLength: 4 })), { maxLength: 30 })
  .map((parts) => parts.join(""));

it("only ever removes used tokens and the spaces beside them", () => {
  fc.assert(
    fc.property(text, (input) => {
      const r = tokenize(input);
      // Rebuild the input with every used non-person token blanked out: what is left must
      // be the tokenizer's text, once spaces are compared loosely.
      let kept = "";
      let from = 0;
      for (const t of r.tokens) {
        expect(input.slice(t.start, t.end)).toBe(t.raw);
        if (!t.used || t.kind === "person") continue;
        kept += `${input.slice(from, t.start)} `;
        from = t.end;
      }
      kept += input.slice(from);
      const squash = (s: string) => s.replace(/\s+/g, "");
      expect(squash(r.text)).toBe(squash(kept));
      // Unused tokens and every mention are still in the text.
      for (const t of r.tokens) if (!t.used || t.kind === "person") expect(r.text).toContain(t.raw);
    }),
    { numRuns: 2000 },
  );
});

it("is stable: the text left holds no new mentions or tags", () => {
  fc.assert(
    fc.property(text, (input) => {
      const once = tokenize(input);
      const twice = tokenize(once.text);
      expect(twice.people).toEqual(once.people);
      expect(twice.tags).toEqual([]);
      // A project, type or date used the second time was an unused one the first time.
      for (const t of twice.tokens) {
        if (t.used && t.kind !== "person") {
          expect(once.tokens.some((u) => u.kind === t.kind && !u.used)).toBe(true);
        }
      }
    }),
    { numRuns: 2000 },
  );
});
