import type { KeyboardEvent, MenuItem, MenuItemConstructorOptions } from "electron";
import { describe, expect, it, vi } from "vitest";
import { mainText } from "./main-i18n.js";
import { keyText, trayMenu } from "./tray-menu.js";

function setup(startAtLogin: boolean | undefined, quickAccelerator?: string) {
  const actions = { open: vi.fn(), quick: vi.fn(), setStartAtLogin: vi.fn(), quit: vi.fn() };
  const menu = trayMenu(mainText("en"), { quickAccelerator, startAtLogin }, actions);
  return { menu, actions };
}

function click(item: MenuItemConstructorOptions | undefined, checked = false): void {
  item?.click?.({ checked } as MenuItem, undefined, {} as KeyboardEvent);
}

describe("trayMenu", () => {
  it("offers Open, Quick capture, start at login and Quit, in that order", () => {
    const { menu } = setup(false, "Control+Alt+N");
    expect(menu.map((item) => item.label ?? item.type)).toEqual([
      "Open NGZ",
      "Quick capture",
      "separator",
      "Start NGZ when I log in",
      "separator",
      "Quit NGZ",
    ]);
    expect(menu[1]).toMatchObject({ accelerator: "Control+Alt+N", registerAccelerator: false });
    expect(menu[3]).toMatchObject({ type: "checkbox", checked: false });
  });

  it("runs each item's action", () => {
    const { menu, actions } = setup(true);
    click(menu[0]);
    click(menu[1]);
    click(menu[3], false);
    click(menu[5]);
    expect(actions.open).toHaveBeenCalledOnce();
    expect(actions.quick).toHaveBeenCalledOnce();
    expect(actions.setStartAtLogin).toHaveBeenCalledWith(false);
    expect(actions.quit).toHaveBeenCalledOnce();
  });

  it("leaves start at login out where the system can't set it, and shows no key when none", () => {
    const { menu } = setup(undefined);
    expect(menu.map((item) => item.label ?? item.type)).toEqual([
      "Open NGZ",
      "Quick capture",
      "separator",
      "Quit NGZ",
    ]);
    expect(menu[1]).not.toHaveProperty("accelerator");
  });

  it("is in Arabic when the UI is", () => {
    const actions = { open: vi.fn(), quick: vi.fn(), setStartAtLogin: vi.fn(), quit: vi.fn() };
    const menu = trayMenu(
      mainText("ar"),
      { quickAccelerator: undefined, startAtLogin: false },
      actions,
    );
    expect(menu[0]?.label).toBe("فتح NGZ");
  });
});

describe("keyText", () => {
  it("shows the default keys, Ctrl on Windows and Linux, Cmd on macOS", () => {
    expect(keyText({}, "capture.quick", false)).toBe("Ctrl+Alt+N");
    expect(keyText({}, "app.quit", false)).toBe("Ctrl+Q");
    expect(keyText({}, "app.quit", true)).toBe("Cmd+Q");
  });

  it("follows a remap", () => {
    expect(keyText({ "capture.quick": "Alt+Space" }, "capture.quick", false)).toBe("Alt+Space");
  });
});
