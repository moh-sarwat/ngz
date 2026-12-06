import { describe, expect, it } from "vitest";
import {
  chordLabels,
  defaultShortcutClashes,
  type KeyChord,
  parseShortcut,
  resolveShortcuts,
  SHORTCUT_ACTIONS,
  shortcutModes,
} from "./shortcuts.js";

const plain = { mod: false, ctrl: false, alt: false, shift: false, meta: false };
const chord = (code: string, mods: Partial<KeyChord> = {}): KeyChord => ({
  ...plain,
  code,
  ...mods,
});

describe("parseShortcut", () => {
  it.each([
    ["N", [chord("KeyN")]],
    ["n", [chord("KeyN")]],
    ["Ctrl+Alt+N", [chord("KeyN", { ctrl: true, alt: true })]],
    ["mod+k", [chord("KeyK", { mod: true })]],
    ["Cmd+K", [chord("KeyK", { meta: true })]],
    ["G P", [chord("KeyG"), chord("KeyP")]],
    ["  g   p ", [chord("KeyG"), chord("KeyP")]],
    ["?", [chord("Slash", { shift: true })]],
    ["/", [chord("Slash")]],
    ["Shift+Enter", [chord("Enter", { shift: true })]],
    ["Esc", [chord("Escape")]],
    ["Up", [chord("ArrowUp")]],
    ["↑", [chord("ArrowUp")]],
    ["Del", [chord("Delete")]],
    ["F12", [chord("F12")]],
    ["7", [chord("Digit7")]],
    ["Ctrl++", [chord("Equal", { ctrl: true, shift: true })]],
  ])("reads %s", (text, expected) => {
    expect(parseShortcut(text)).toEqual(expected);
  });

  it.each([
    "",
    "   ",
    "G P T", // three keys in a row
    "Ctrl+",
    "Hyper+K",
    "Ctrl+Ctrl+K",
    "Mod+Ctrl+K",
    "Shift+?",
    "ل", // an Arabic letter: keys are named by their English label
    "F13",
    "KeyN",
  ])("refuses %j", (text) => {
    expect(parseShortcut(text)).toBeUndefined();
  });
});

describe("the registry", () => {
  it("has unique ids and readable default keys", () => {
    const ids = SHORTCUT_ACTIONS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of SHORTCUT_ACTIONS) expect(parseShortcut(a.keys), a.id).toBeDefined();
  });

  it("has no two actions on the same keys at the same time", () => {
    expect(defaultShortcutClashes()).toEqual([]);
  });
});

function keysOf(resolved: ReturnType<typeof resolveShortcuts>, id: string) {
  return resolved.bindings.find((b) => b.id === id)?.keys;
}

describe("resolveShortcuts", () => {
  it("uses the defaults when there are no remaps", () => {
    const r = resolveShortcuts({});
    expect(r.warnings).toEqual([]);
    expect(r.bindings.map((b) => b.id)).toEqual(SHORTCUT_ACTIONS.map((a) => a.id));
    expect(r.bindings.every((b) => !b.remapped)).toBe(true);
  });

  it("applies a remap", () => {
    const r = resolveShortcuts({ "go.project": "G O", "capture.quick": "Ctrl+Alt+J" });
    expect(r.warnings).toEqual([]);
    expect(keysOf(r, "go.project")).toBe("G O");
    expect(r.bindings.find((b) => b.id === "go.project")?.remapped).toBe(true);
    expect(keysOf(r, "capture.quick")).toBe("Ctrl+Alt+J");
  });

  it("lets two actions swap keys", () => {
    const r = resolveShortcuts({ "list.next": "K", "list.previous": "J" });
    expect(r.warnings).toEqual([]);
    expect(keysOf(r, "list.next")).toBe("K");
    expect(keysOf(r, "list.previous")).toBe("J");
  });

  it("keeps the default and warns for an unknown action or unreadable keys", () => {
    const r = resolveShortcuts({
      "go.nowhere": "G N",
      "palette.open": "Ctrl+Q+Q",
      "go.timeline": "G L",
    });
    expect(r.warnings).toEqual([
      { code: "UNKNOWN_ACTION", action: "go.nowhere", keys: "G N" },
      { code: "UNREADABLE_KEYS", action: "palette.open", keys: "Ctrl+Q+Q" },
    ]);
    expect(keysOf(r, "palette.open")).toBe("Mod+K");
    expect(keysOf(r, "go.timeline")).toBe("G L"); // the good remap still applies
  });

  it("keeps the default when the remap takes another action's key", () => {
    const r = resolveShortcuts({ "search.open": "N" });
    expect(r.warnings).toEqual([
      { code: "KEYS_TAKEN", action: "search.open", keys: "N", takenBy: "input.focus" },
    ]);
    expect(keysOf(r, "search.open")).toBe("/");
    expect(keysOf(r, "input.focus")).toBe("N");
  });

  it("keeps the quick-capture key unless the remap is one key with Ctrl, Alt, Cmd or Mod", () => {
    for (const keys of ["N", "Shift+N", "Ctrl+Alt+N Q"]) {
      const r = resolveShortcuts({ "capture.quick": keys });
      expect(r.warnings).toEqual([
        { code: "GLOBAL_NEEDS_MODIFIER", action: "capture.quick", keys },
      ]);
      expect(keysOf(r, "capture.quick")).toBe("Ctrl+Alt+N");
    }
    for (const keys of ["Alt+Space", "Mod+Shift+J", "Cmd+F5"]) {
      expect(resolveShortcuts({ "capture.quick": keys }).warnings).toEqual([]);
    }
  });

  it("refuses a single key that starts a two-key sequence", () => {
    const r = resolveShortcuts({ "search.open": "G" });
    expect(r.warnings).toMatchObject([{ code: "KEYS_TAKEN", takenBy: "go.capture" }]);
  });

  it("allows the same key where the two can't be live together", () => {
    // Enter saves while typing and opens an item while navigating; D is free while typing.
    const r = resolveShortcuts({ "entry.editLast": "Ctrl+D", "list.open": "Enter" });
    expect(r.warnings).toEqual([]);
  });

  it("refuses a command key in the input that an app-wide command key already has", () => {
    const r = resolveShortcuts({ "entry.saveAsTyped": "Mod+K" });
    expect(r.warnings).toMatchObject([{ code: "KEYS_TAKEN", takenBy: "palette.open" }]);
  });

  it("drops the later of two remaps that clash", () => {
    const r = resolveShortcuts({ "go.timeline": "G O", "go.project": "G O" });
    expect(r.warnings).toEqual([
      { code: "KEYS_TAKEN", action: "go.project", keys: "G O", takenBy: "go.timeline" },
    ]);
    expect(keysOf(r, "go.timeline")).toBe("G O");
    expect(keysOf(r, "go.project")).toBe("G P");
  });
});

describe("chordLabels", () => {
  const labels = (keys: string, mac: boolean) =>
    (parseShortcut(keys) ?? []).map((c) => chordLabels(c, mac).join("+")).join(" ");

  it.each([
    ["Mod+K", "Ctrl+K", "Cmd+K"],
    ["Mod+Shift+L", "Ctrl+Shift+L", "Shift+Cmd+L"],
    ["Ctrl+Alt+N", "Ctrl+Alt+N", "Ctrl+Option+N"],
    ["?", "?", "?"],
    ["/", "/", "/"],
    ["Shift+Enter", "Shift+Enter", "Shift+Enter"],
    ["Esc", "Esc", "Esc"],
    ["Del", "Del", "Del"],
    ["Up", "↑", "↑"],
    ["G P", "G P", "G P"],
    ["Shift+1", "!", "!"],
    ["F5", "F5", "F5"],
    ["Cmd+.", "Meta+.", "Cmd+."],
  ])("shows %s as %s, and %s on a Mac", (keys, other, mac) => {
    expect(labels(keys, false)).toBe(other);
    expect(labels(keys, true)).toBe(mac);
  });

  it("shows every default as keys that read back the same, Mod aside", () => {
    const withoutMod = (keys: string) =>
      parseShortcut(keys)?.map((c) => ({ ...c, ctrl: c.ctrl || c.mod, mod: false }));
    for (const action of SHORTCUT_ACTIONS) {
      const shown = labels(action.keys, false);
      expect(withoutMod(shown), action.id).toEqual(withoutMod(action.keys));
    }
  });
});

describe("shortcutModes", () => {
  const modZ = [chord("KeyZ", { mod: true })];

  it("leaves Ctrl/Cmd+Z to a text box while typing, and undoes elsewhere", () => {
    expect(shortcutModes("app", modZ, "undo")).toEqual({ typing: false, navigating: true });
  });

  it("keeps other app-wide keys with a modifier live while typing", () => {
    const modK = [chord("KeyK", { mod: true })];
    expect(shortcutModes("app", modK, "palette.open")).toEqual({ typing: true, navigating: true });
    // A remap of undo onto other keys still leaves them to the text box.
    expect(shortcutModes("app", modK, "undo").typing).toBe(false);
  });
});
