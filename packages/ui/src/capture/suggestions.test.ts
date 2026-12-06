import type { Vocabulary } from "@ngz/contracts";
import { describe, expect, it } from "vitest";
import { insert, suggest, tokenAt } from "./suggestions.js";

const words: Vocabulary = {
  projects: [
    { slug: "atlas", name: "Atlas checkout redesign", aliases: ["الدفع الجديد"] },
    { slug: "applepaynative", name: "Apple Pay native", aliases: [] },
    { slug: "harbor", name: "Harbor partner integration", aliases: ["partner api"] },
  ],
  types: [
    { key: "decision", label: "Decision", labelAr: "قرار", letter: "d", loop: false, due: false },
    { key: "blocker", label: "Blocker", labelAr: "عائق", letter: "b", loop: true, due: false },
    { key: "action", label: "Action", labelAr: "إجراء", letter: "a", loop: true, due: true },
  ],
  people: [
    { handle: "sara", name: "Sara Haddad", aliases: ["سارة"] },
    { handle: "omar", name: "Omar Khalil", aliases: [] },
  ],
};
const label = (s: string) => `[${s}]`;
const tokens = (text: string, cursor = text.length, language: "en" | "ar" = "en") => {
  const token = tokenAt(text, cursor);
  return token === undefined
    ? undefined
    : suggest(words, token, language, label).map((s) => s.token);
};

describe("tokenAt", () => {
  it("finds the token the cursor is in, from its sign to the end of its word", () => {
    expect(tokenAt("met #atl", 8)).toEqual({ sign: "#", query: "atl", start: 4, end: 8 });
    expect(tokenAt("met #atlas today", 7)).toEqual({ sign: "#", query: "at", start: 4, end: 10 });
    expect(tokenAt("line\n@sa", 8)).toMatchObject({ sign: "@", query: "sa" });
    expect(tokenAt("!", 1)).toMatchObject({ sign: "!", query: "" });
  });

  it("finds none outside a token, or where the sign is inside a word", () => {
    expect(tokenAt("met #atlas ", 11)).toBeUndefined();
    expect(tokenAt("a@b.com", 7)).toBeUndefined();
    expect(tokenAt("plain", 3)).toBeUndefined();
    expect(tokenAt("#atlas", 0)).toBeUndefined();
  });
});

describe("suggest", () => {
  it("offers every project for a bare #, and narrows by slug, name or alias", () => {
    expect(tokens("#")).toEqual(["#atlas", "#applepaynative", "#harbor"]);
    // Harbor too: its alias "partner api" has a word starting with "ap".
    expect(tokens("#ap")).toEqual(["#applepaynative", "#harbor"]);
    expect(tokens("#partner")).toEqual(["#harbor"]);
    expect(tokens("#الدَّفع")).toEqual(["#atlas"]);
    expect(tokens("#zzz")).toEqual([]);
  });

  it("puts an exact match first, then names that start with the query, then the rest", () => {
    expect(tokens("#check")).toEqual(["#atlas"]);
    expect(tokens("#a")).toEqual(["#atlas", "#applepaynative", "#harbor"]);
  });

  it("offers types by key, letter or label in either language, then the statuses", () => {
    // The letter is an exact match, so it comes before "done".
    expect(tokens("!d")).toEqual(["!decision", "!status done"]);
    expect(tokens("!عا")).toEqual(["!blocker"]);
    expect(tokens("!st")).toEqual([
      "!status on-track",
      "!status at-risk",
      "!status blocked",
      "!status paused",
      "!status done",
    ]);
    expect(tokens("!risk")).toEqual(["!status at-risk"]);
  });

  it("leaves the statuses out when asked, as the timeline's filter does", () => {
    const token = tokenAt("!d", 2);
    if (token === undefined) throw new Error("no token");
    expect(suggest(words, token, "en", label, { statuses: false }).map((s) => s.token)).toEqual([
      "!decision",
    ]);
  });

  it("a type without a letter is offered by its key and labels only", () => {
    const status = { key: "status", label: "Status", labelAr: "حالة", letter: "" };
    const withStatus = { ...words, types: [{ ...status, loop: false, due: false }] };
    const token = tokenAt("!s", 2);
    if (token === undefined) throw new Error("no token");
    expect(
      suggest(withStatus, token, "en", label, { statuses: false }).map((s) => s.token),
    ).toEqual(["!status"]);
  });

  it("shows type labels in the app's language", () => {
    const token = tokenAt("!b", 2);
    if (token === undefined) throw new Error("no token");
    expect(suggest(words, token, "ar", label)[0]?.label).toBe("عائق");
  });

  it("offers people by handle, name or alias", () => {
    expect(tokens("@")).toEqual(["@sara", "@omar"]);
    expect(tokens("@kha")).toEqual(["@omar"]);
    expect(tokens("@سا")).toEqual(["@sara"]);
  });
});

describe("insert", () => {
  it("replaces the whole token and leaves one space after it", () => {
    const token = tokenAt("met #at today", 7);
    if (token === undefined) throw new Error("no token");
    expect(insert("met #at today", token, { id: "atlas", token: "#atlas", label: "" })).toEqual({
      text: "met #atlas today",
      cursor: 11,
    });
    const end = tokenAt("!st", 3);
    if (end === undefined) throw new Error("no token");
    expect(insert("!st", end, { id: "s", token: "!status at-risk", label: "" })).toEqual({
      text: "!status at-risk ",
      cursor: 16,
    });
  });
});
