// "Start NGZ when I log in" (ADR-0029), off by default. The system keeps the setting, so it is
// never out of step with what will happen: Windows and macOS through Electron's login items,
// Linux through a file in ~/.config/autostart, which GNOME, KDE and others read. Started that
// way, NGZ opens in the tray with no window. No Electron here: index.ts passes in `app`.
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** Added to the command the system runs at login, so NGZ knows to start in the tray. */
export const HIDDEN_FLAG = "--hidden";

/** The part of Electron's `app` this needs, on Windows and macOS. */
export interface SystemLoginItems {
  getLoginItemSettings(options?: { path?: string; args?: string[] }): { openAtLogin: boolean };
  setLoginItemSettings(settings: { openAtLogin: boolean; path?: string; args?: string[] }): void;
}

/** How to start this NGZ: the program, and what it needs before the flag (the app's folder in development). */
export interface LaunchCommand {
  exec: string;
  args: readonly string[];
}

export interface LoginItem {
  /** False on a system NGZ can't set this on; the tray then leaves it out. */
  readonly supported: boolean;
  isOn(): Promise<boolean>;
  set(on: boolean): Promise<void>;
}

export function loginItem(options: {
  platform: NodeJS.Platform;
  system: SystemLoginItems;
  command: LaunchCommand;
  /** Where Linux desktops look for programs to start at login: ~/.config/autostart. */
  autostartDir: string;
}): LoginItem {
  const { platform, system, command } = options;
  if (platform === "win32") {
    const item = { path: command.exec, args: [...command.args, HIDDEN_FLAG] };
    return {
      supported: true,
      isOn: async () => system.getLoginItemSettings(item).openAtLogin,
      set: async (on) => system.setLoginItemSettings({ ...item, openAtLogin: on }),
    };
  }
  if (platform === "darwin") {
    // macOS has no arguments for login items; NGZ asks the system how it was started instead.
    return {
      supported: true,
      isOn: async () => system.getLoginItemSettings().openAtLogin,
      set: async (on) => system.setLoginItemSettings({ openAtLogin: on }),
    };
  }
  if (platform === "linux") return linuxAutostart(options.autostartDir, command);
  return { supported: false, isOn: async () => false, set: async () => {} };
}

/** True when the system started NGZ at login, so it should open in the tray with no window. */
export function startedAtLogin(
  argv: readonly string[],
  platform: NodeJS.Platform,
  wasOpenedAtLogin: () => boolean,
): boolean {
  if (argv.includes(HIDDEN_FLAG)) return true;
  return platform === "darwin" && wasOpenedAtLogin();
}

const DESKTOP_FILE = "ngz.desktop";

function linuxAutostart(dir: string, command: LaunchCommand): LoginItem {
  const file = join(dir, DESKTOP_FILE);
  return {
    supported: true,
    async isOn() {
      try {
        await readFile(file, "utf8");
        return true;
      } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "ENOENT") return false;
        throw error;
      }
    },
    async set(on) {
      if (!on) {
        await rm(file, { force: true });
        return;
      }
      await mkdir(dir, { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      await writeFile(temp, autostartEntry(command), "utf8");
      await rename(temp, file);
    },
  };
}

/** The autostart file's text (freedesktop.org Desktop Entry). */
export function autostartEntry(command: LaunchCommand): string {
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Name=NGZ",
    "Comment=Start NGZ in the tray when you log in",
    `Exec=${execField([command.exec, ...command.args, HIDDEN_FLAG])}`,
    "Terminal=false",
    "X-GNOME-Autostart-enabled=true",
    "",
  ].join("\n");
}

/**
 * The `Exec=` value for these arguments. An argument with anything but plain characters is
 * put in double quotes, with `"`, `` ` ``, `$` and `\` escaped; then, as for every string in
 * the file, `\` is doubled. `%` is doubled, since `%x` is a field code.
 */
export function execField(args: readonly string[]): string {
  return args
    .map((arg) =>
      /^[\w\-./=:,+@]+$/.test(arg) ? arg : `"${arg.replace(/["`$\\]/g, (c) => `\\${c}`)}"`,
    )
    .join(" ")
    .replace(/\\/g, "\\\\")
    .replace(/%/g, "%%");
}
