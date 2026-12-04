// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { isMac, modeFor } from "./shortcuts.js";

describe("modeFor", () => {
  it("is typing in a text field, a text area or editable text, and navigating elsewhere", () => {
    const input = document.createElement("input");
    const area = document.createElement("textarea");
    const editable = document.createElement("div");
    editable.contentEditable = "true";
    Object.defineProperty(editable, "isContentEditable", { value: true });
    expect(modeFor(input)).toBe("typing");
    expect(modeFor(area)).toBe("typing");
    expect(modeFor(editable)).toBe("typing");
    expect(modeFor(document.createElement("button"))).toBe("navigating");
    expect(modeFor(document.body)).toBe("navigating");
    expect(modeFor(window)).toBe("navigating");
  });
});

describe("isMac", () => {
  it("reads the browser's user agent", () => {
    expect(isMac({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0) Electron/40" })).toBe(
      true,
    );
    expect(isMac({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Electron/40" })).toBe(
      false,
    );
    expect(isMac({ userAgent: "Mozilla/5.0 (X11; Linux x86_64) Electron/40" })).toBe(false);
  });
});
