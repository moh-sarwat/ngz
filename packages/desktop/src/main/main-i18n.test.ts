import { describe, expect, it } from "vitest";
import { mainResources, mainText } from "./main-i18n.js";

function keys(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, inner]) =>
    keys(inner, prefix === "" ? key : `${prefix}.${key}`),
  );
}

describe("mainText", () => {
  it("has the same keys in English and Arabic, none empty", () => {
    const en = keys(mainResources.en.translation).sort();
    expect(keys(mainResources.ar.translation).sort()).toEqual(en);
    for (const key of en) {
      expect(mainText("en")(key)).not.toBe("");
      expect(mainText("ar")(key)).not.toBe("");
    }
  });

  it("speaks the language asked for, with the keys put in", () => {
    expect(mainText("en")("tray.quit")).toBe("Quit NGZ");
    expect(mainText("ar")("tray.quit")).toBe("إنهاء NGZ");
    expect(mainText("ar")("closeNote.message", { quickKey: "Ctrl+Alt+N" })).toContain("Ctrl+Alt+N");
  });
});
