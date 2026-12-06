import { describe, expect, it, vi } from "vitest";
import { QuickKey, type SystemKeys } from "./quick-key.js";

function setup(taken: readonly string[] = []) {
  const held = new Map<string, () => void>();
  const keys: SystemKeys = {
    register: vi.fn((accelerator: string, callback: () => void) => {
      if (taken.includes(accelerator) || held.has(accelerator)) return false;
      held.set(accelerator, callback);
      return true;
    }),
    unregister: vi.fn((accelerator: string) => {
      held.delete(accelerator);
    }),
  };
  const action = vi.fn();
  const key = new QuickKey({ keys, action, log: vi.fn() });
  return { key, keys, held, action };
}

describe("QuickKey", () => {
  it("holds Ctrl+Alt+N by default, and pressing it runs the action", () => {
    const { key, held, action } = setup();
    expect(key.sync({})).toBe("on");
    expect([...held.keys()]).toEqual(["Control+Alt+N"]);
    held.get("Control+Alt+N")?.();
    expect(action).toHaveBeenCalledOnce();
  });

  it("follows a remap, giving back the old key", () => {
    const { key, held } = setup();
    key.sync({});
    expect(key.sync({ "capture.quick": "Alt+Space" })).toBe("on");
    expect([...held.keys()]).toEqual(["Alt+Space"]);
  });

  it("does nothing when the key in force has not changed", () => {
    const { key, keys } = setup();
    key.sync({});
    key.sync({ "go.project": "G O" });
    expect(keys.register).toHaveBeenCalledOnce();
    expect(keys.unregister).not.toHaveBeenCalled();
  });

  it("says when another app holds the key, and tries again once the remap changes", () => {
    const { key, held } = setup(["Control+Alt+N"]);
    expect(key.sync({})).toBe("taken");
    expect(key.sync({ "capture.quick": "Ctrl+Alt+J" })).toBe("on");
    expect([...held.keys()]).toEqual(["Control+Alt+J"]);
  });

  it("counts a key the system refuses outright as taken", () => {
    const keys: SystemKeys = {
      register: () => {
        throw new Error("bad accelerator");
      },
      unregister: vi.fn(),
    };
    const log = vi.fn();
    const key = new QuickKey({ keys, action: vi.fn(), log });
    expect(key.sync({})).toBe("taken");
    expect(log).toHaveBeenCalledOnce();
  });

  it("gives the key back when released", () => {
    const { key, held } = setup();
    key.sync({});
    key.release();
    expect(held.size).toBe(0);
    expect(key.state).toBe("taken");
  });
});
