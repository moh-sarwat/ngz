import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  autostartEntry,
  execField,
  HIDDEN_FLAG,
  loginItem,
  type SystemLoginItems,
  startedAtLogin,
} from "./login-item.js";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "ngz-login-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function fakeSystem(): SystemLoginItems & { on: boolean } {
  const system = {
    on: false,
    getLoginItemSettings: vi.fn(() => ({ openAtLogin: system.on })),
    setLoginItemSettings: vi.fn((settings: { openAtLogin: boolean }) => {
      system.on = settings.openAtLogin;
    }),
  };
  return system;
}

const command = { exec: "C:\\NGZ\\electron.exe", args: ["C:\\NGZ\\app"] };

describe("loginItem", () => {
  it("on Windows, registers the program with the app's folder and --hidden", async () => {
    const system = fakeSystem();
    const item = loginItem({ platform: "win32", system, command, autostartDir: dir });
    expect(item.supported).toBe(true);
    expect(await item.isOn()).toBe(false);
    await item.set(true);
    expect(system.setLoginItemSettings).toHaveBeenCalledWith({
      openAtLogin: true,
      path: "C:\\NGZ\\electron.exe",
      args: ["C:\\NGZ\\app", HIDDEN_FLAG],
    });
    expect(await item.isOn()).toBe(true);
    expect(system.getLoginItemSettings).toHaveBeenLastCalledWith({
      path: "C:\\NGZ\\electron.exe",
      args: ["C:\\NGZ\\app", HIDDEN_FLAG],
    });
  });

  it("on macOS, sets the login item with no arguments", async () => {
    const system = fakeSystem();
    const item = loginItem({ platform: "darwin", system, command, autostartDir: dir });
    await item.set(true);
    expect(system.setLoginItemSettings).toHaveBeenCalledWith({ openAtLogin: true });
    expect(await item.isOn()).toBe(true);
  });

  it("on Linux, writes and removes ~/.config/autostart/ngz.desktop", async () => {
    const system = fakeSystem();
    const autostart = join(dir, "autostart");
    const linuxCommand = { exec: "/opt/NGZ/ngz", args: [] };
    const item = loginItem({
      platform: "linux",
      system,
      command: linuxCommand,
      autostartDir: autostart,
    });
    expect(await item.isOn()).toBe(false);
    await item.set(true);
    expect(await item.isOn()).toBe(true);
    const text = await readFile(join(autostart, "ngz.desktop"), "utf8");
    expect(text).toBe(autostartEntry(linuxCommand));
    expect(text).toContain("Exec=/opt/NGZ/ngz --hidden\n");
    await item.set(false);
    expect(await item.isOn()).toBe(false);
    await item.set(false);
    expect(system.setLoginItemSettings).not.toHaveBeenCalled();
  });

  it("is not offered on other systems", async () => {
    const item = loginItem({
      platform: "freebsd",
      system: fakeSystem(),
      command,
      autostartDir: dir,
    });
    expect(item.supported).toBe(false);
    expect(await item.isOn()).toBe(false);
  });
});

describe("execField", () => {
  it("leaves plain paths alone", () => {
    expect(execField(["/usr/bin/ngz", "--hidden"])).toBe("/usr/bin/ngz --hidden");
  });

  it("quotes and escapes paths with spaces and special characters", () => {
    expect(execField(["/home/a b/NGZ.AppImage"])).toBe('"/home/a b/NGZ.AppImage"');
    expect(execField(['/x/"q"$v`c`'])).toBe('"/x/\\\\"q\\\\"\\\\$v\\\\`c\\\\`"');
    expect(execField(["/x/50%"])).toBe('"/x/50%%"');
  });
});

describe("startedAtLogin", () => {
  it("is true with --hidden, or on macOS when the system says so", () => {
    expect(startedAtLogin(["ngz", HIDDEN_FLAG], "win32", () => false)).toBe(true);
    expect(startedAtLogin(["ngz"], "win32", () => true)).toBe(false);
    expect(startedAtLogin(["ngz"], "darwin", () => true)).toBe(true);
    expect(startedAtLogin(["ngz"], "linux", () => false)).toBe(false);
  });
});
