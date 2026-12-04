import { resolveShortcuts, type ShortcutId } from "@ngz/contracts";
import { describe, expect, it } from "vitest";
import { createShortcutMatcher, type KeyPress } from "./matcher.js";

const { bindings } = resolveShortcuts({});
const all = () => true;
const only =
  (...ids: ShortcutId[]) =>
  (id: ShortcutId) =>
    ids.includes(id);

const key = (code: string, mods: Partial<KeyPress> = {}): KeyPress => ({
  code,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...mods,
});

describe("the shortcut matcher", () => {
  it("matches by physical key, whatever character the layout types", () => {
    const m = createShortcutMatcher(bindings, { mac: false });
    // With an Arabic layout, KeyN types "ى"; the event's code is still KeyN.
    expect(m.press(key("KeyN"), "navigating", all, 0)).toEqual({
      kind: "action",
      id: "input.focus",
    });
  });

  it("completes a two-key sequence within 800 ms", () => {
    const m = createShortcutMatcher(bindings, { mac: false });
    expect(m.press(key("KeyG"), "navigating", all, 1000)).toEqual({ kind: "pending" });
    expect(m.press(key("KeyP"), "navigating", all, 1800)).toEqual({
      kind: "action",
      id: "go.project",
    });
  });

  it("lets a sequence time out after 800 ms; the late key then counts on its own", () => {
    const m = createShortcutMatcher(bindings, { mac: false });
    m.press(key("KeyG"), "navigating", all, 1000);
    expect(m.press(key("KeyP"), "navigating", all, 1801)).toEqual({
      kind: "action",
      id: "list.changeProject",
    });
  });

  it("ignores modifier keys pressed alone between the two keys", () => {
    const m = createShortcutMatcher(bindings, { mac: false });
    m.press(key("KeyG"), "navigating", all, 0);
    expect(m.press(key("ShiftLeft", { shiftKey: true }), "navigating", all, 10).kind).toBe("none");
    expect(m.press(key("KeyT"), "navigating", all, 20)).toEqual({
      kind: "action",
      id: "go.timeline",
    });
  });

  it("starts over when the second key is not part of a sequence", () => {
    const m = createShortcutMatcher(bindings, { mac: false });
    m.press(key("KeyG"), "navigating", all, 0);
    expect(m.press(key("KeyQ"), "navigating", all, 10).kind).toBe("none");
    expect(m.press(key("KeyC"), "navigating", all, 20).kind).toBe("none");
  });

  it("keeps plain keys out of the way while typing; command keys still work", () => {
    const m = createShortcutMatcher(bindings, { mac: false });
    expect(m.press(key("KeyN"), "typing", all, 0).kind).toBe("none");
    expect(m.press(key("KeyG"), "typing", all, 0).kind).toBe("none");
    expect(m.press(key("KeyK", { ctrlKey: true }), "typing", all, 0)).toEqual({
      kind: "action",
      id: "palette.open",
    });
    expect(m.press(key("Enter"), "typing", all, 0)).toEqual({ kind: "action", id: "entry.save" });
    expect(m.press(key("Enter"), "navigating", all, 0)).toEqual({
      kind: "action",
      id: "list.open",
    });
  });

  it("reads Mod as Cmd on macOS and Ctrl elsewhere", () => {
    const mac = createShortcutMatcher(bindings, { mac: true });
    const pc = createShortcutMatcher(bindings, { mac: false });
    const cmdK = key("KeyK", { metaKey: true });
    const ctrlK = key("KeyK", { ctrlKey: true });
    expect(mac.press(cmdK, "navigating", all, 0).kind).toBe("action");
    expect(mac.press(ctrlK, "navigating", all, 0).kind).toBe("none");
    expect(pc.press(ctrlK, "navigating", all, 0).kind).toBe("action");
    expect(pc.press(cmdK, "navigating", all, 0).kind).toBe("none");
  });

  it("needs the exact modifiers: ? is Shift+/, and / is / alone", () => {
    const m = createShortcutMatcher(bindings, { mac: false });
    expect(m.press(key("Slash", { shiftKey: true }), "navigating", all, 0)).toEqual({
      kind: "action",
      id: "help.shortcuts",
    });
    expect(m.press(key("Slash"), "navigating", all, 0)).toEqual({
      kind: "action",
      id: "search.open",
    });
    expect(m.press(key("KeyN", { altKey: true }), "navigating", all, 0).kind).toBe("none");
  });

  it("passes keys through for actions the screen does not handle", () => {
    const m = createShortcutMatcher(bindings, { mac: false });
    expect(m.press(key("KeyJ"), "navigating", only("input.focus"), 0).kind).toBe("none");
    expect(m.press(key("KeyG"), "navigating", only("input.focus"), 0).kind).toBe("none");
  });

  it("never fires the quick-capture key inside the app; the system owns it", () => {
    const m = createShortcutMatcher(bindings, { mac: false });
    const press = key("KeyN", { ctrlKey: true, altKey: true });
    expect(m.press(press, "navigating", all, 0).kind).toBe("none");
  });

  it("uses remapped keys", () => {
    const remapped = resolveShortcuts({ "go.project": "G O" }).bindings;
    const m = createShortcutMatcher(remapped, { mac: false });
    m.press(key("KeyG"), "navigating", all, 0);
    expect(m.press(key("KeyO"), "navigating", all, 10)).toEqual({
      kind: "action",
      id: "go.project",
    });
    m.press(key("KeyG"), "navigating", all, 20);
    expect(m.press(key("KeyP"), "navigating", all, 30)).toEqual({
      kind: "action",
      id: "list.changeProject",
    });
  });

  it("forgets a half-typed sequence on reset", () => {
    const m = createShortcutMatcher(bindings, { mac: false });
    m.press(key("KeyG"), "navigating", all, 0);
    m.reset();
    expect(m.press(key("KeyC"), "navigating", all, 10).kind).toBe("none");
  });
});
