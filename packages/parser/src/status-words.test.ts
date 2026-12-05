import { describe, expect, it } from "vitest";
import { readStatus } from "./status-words.js";

describe("readStatus", () => {
  it.each([
    ["on track since Monday", "on-track"],
    ["On-Track", "on-track"],
    ["at risk: vendor late", "at-risk"],
    ["AT-RISK", "at-risk"],
    ["blocked by legal", "blocked"],
    ["on hold until March", "paused"],
    ["paused", "paused"],
    ["done.", "done"],
    ["مُعرَّض للخطر بسبب المورد", "at-risk"],
    ["على المسار", "on-track"],
    ["متوقف", "blocked"],
    ["منجز", "done"],
  ])("reads %j as %s", (text, status) => {
    expect(readStatus(text)).toBe(status);
  });

  it("reads only the first words, and nothing that is not a status", () => {
    for (const text of ["Pending", "", "vendor is at risk", "track on", "doneish"]) {
      expect(readStatus(text)).toBeUndefined();
    }
  });
});
