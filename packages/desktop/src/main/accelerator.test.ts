import { parseShortcut } from "@ngz/contracts";
import { describe, expect, it } from "vitest";
import { toAccelerator } from "./accelerator.js";

const of = (keys: string) => {
  const sequence = parseShortcut(keys);
  if (sequence === undefined) throw new Error(`cannot read ${keys}`);
  return toAccelerator(sequence);
};

describe("toAccelerator", () => {
  it("writes the default quick-capture key", () => {
    expect(of("Ctrl+Alt+N")).toBe("Control+Alt+N");
  });

  it("writes Mod as Ctrl or Cmd, and Cmd as Super", () => {
    expect(of("Mod+Shift+J")).toBe("CommandOrControl+Shift+J");
    expect(of("Cmd+Space")).toBe("Super+Space");
  });

  it("names digits, F-keys and punctuation", () => {
    expect(of("Alt+7")).toBe("Alt+7");
    expect(of("Ctrl+F5")).toBe("Control+F5");
    expect(of("Ctrl+/")).toBe("Control+/");
    expect(of("Ctrl+?")).toBe("Control+Shift+/");
    expect(of("Alt+Up")).toBe("Alt+Up");
  });

  it("gives nothing for two keys in a row", () => {
    expect(of("G P")).toBeUndefined();
  });
});
