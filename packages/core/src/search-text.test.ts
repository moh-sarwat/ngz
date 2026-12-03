import { describe, expect, it } from "vitest";
import { foldForSearch, ftsQuery, indexText, stripArticle } from "./search-text.js";

describe("foldForSearch", () => {
  it.each([
    ["alef with hamza above", "أحمد", "احمد"],
    ["alef with hamza below", "إدارة", "اداره"],
    ["alef with madda", "آخر", "اخر"],
    ["alef wasla", "ٱلدفع", "الدفع"],
    ["alef + combining hamza", "أحمد", "احمد"],
    ["taa marbuta", "مدينة", "مدينه"],
    ["alef maqsura", "مستشفى", "مستشفي"],
    ["diacritics", "مُدِيرٌ", "مدير"],
    ["shadda and superscript alef", "الدَّفْع هٰذا", "الدفع هذا"],
    ["tatweel", "مـــدير", "مدير"],
    ["Arabic-Indic digits", "٢٠٢٦/١٢", "2026/12"],
    ["Eastern Arabic-Indic digits", "۲۸", "28"],
    ["case", "Atlas GO-Live", "atlas go-live"],
  ])("%s", (_, input, expected) => {
    expect(foldForSearch(input)).toBe(expected);
  });

  it("leaves Latin accents for the tokenizer", () => {
    expect(foldForSearch("Café")).toBe("café");
  });
});

describe("indexText", () => {
  it("adds Arabic words again without the article", () => {
    expect(indexText("الدفع الجديد")).toBe("الدفع الجديد\nدفع جديد");
  });

  it.each([
    ["وال", "والمشروع", "مشروع"],
    ["فال", "فالتسليم", "تسليم"],
    ["بال", "بالموعد", "موعد"],
    ["كال", "كالعادة", "عاده"],
    ["لل", "للمراجعة", "مراجعه"],
  ])("strips %s", (_, word, bare) => {
    expect(indexText(word)).toBe(`${foldForSearch(word)}\n${bare}`);
  });

  it("keeps words that are only the article and one letter", () => {
    expect(indexText("الي")).toBe("الي");
  });

  it("leaves text with no article as folded", () => {
    expect(indexText("Payment مدير")).toBe("payment مدير");
  });

  it("adds each bare word once", () => {
    expect(indexText("الدفع والدفع")).toBe("الدفع والدفع\nدفع");
  });
});

describe("ftsQuery", () => {
  it("turns words into quoted prefixes, all required", () => {
    expect(ftsQuery("pay risk")).toBe('"pay"* "risk"*');
  });

  it("folds Arabic the same way as the index", () => {
    expect(ftsQuery("الدَّفع إدارة")).toBe('"الدفع"* "اداره"*');
  });

  it("treats FTS syntax as plain text", () => {
    expect(ftsQuery('a" OR NEAR(b, *c) -d')).toBe('"a"* "or"* "near"* "b"* "c"* "d"*');
  });

  it("returns null when there are no words", () => {
    expect(ftsQuery("  ?! ")).toBeNull();
    expect(ftsQuery("")).toBeNull();
  });
});

describe("stripArticle", () => {
  it.each([
    ["الدفع", "دفع"],
    ["والدفع", "دفع"],
    ["بالدفع", "دفع"],
    ["للدفع", "دفع"],
    ["الي", "الي"], // fewer than two letters after the article
    ["دفع", "دفع"],
    ["alpha", "alpha"],
  ])("%s → %s", (word, expected) => expect(stripArticle(word)).toBe(expected));
});
