import { describe, expect, it } from "vitest";
import { fold } from "./text-fold.js";

describe("fold", () => {
  it("ignores case, accents and Arabic diacritics", () => {
    expect(fold("Café ATLAS")).toBe("cafe atlas");
    expect(fold("الدَّفْع")).toBe("الدفع");
  });
});
