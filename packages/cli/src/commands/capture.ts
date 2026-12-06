// `ngz capture` (ADR-0031): opens NGZ's quick-capture window, starting NGZ if it isn't running.
// Made for a keyboard shortcut on GNOME under Wayland, where an app can't hold a global key.
// NGZ leaves a note in its settings folder saying where it runs from; this starts that with
// `--capture`. A running NGZ takes the request and the new launch closes at once.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  APP_FOLDER_NAME,
  CAPTURE_FLAG,
  LAUNCH_NOTE_FILE,
  LaunchNote,
  NgzError,
} from "@ngz/contracts";
import { EXIT, type ExitCode, type Io, UsageError } from "../io.js";

export async function capture(
  args: string[],
  vaultFlag: string | undefined,
  io: Io,
): Promise<ExitCode> {
  if (args.length > 0) throw new UsageError("ngz capture takes no arguments");
  if (vaultFlag !== undefined) {
    throw new UsageError(
      "--vault does not go with ngz capture: NGZ saves to the vault it has open",
    );
  }
  const note = await whereNgzIs(io);
  try {
    await io.launch(note.exec, [...note.args, CAPTURE_FLAG]);
  } catch (cause) {
    const why = cause instanceof Error ? cause.message : String(cause);
    throw new NgzError(
      "APP_START_FAILED",
      `could not start NGZ from ${note.exec} (${why}); open NGZ once so it notes where it is now, or set NGZ_APP`,
      { cause },
    );
  }
  return EXIT.ok;
}

/** `NGZ_APP` if set, else the note NGZ left the last time it started. */
async function whereNgzIs(io: Io): Promise<LaunchNote> {
  const given = io.env.NGZ_APP;
  if (given !== undefined && given !== "") return { exec: given, args: [] };

  const file = join(settingsDir(io), LAUNCH_NOTE_FILE);
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") {
      throw new NgzError(
        "APP_NOT_FOUND",
        "NGZ has not been opened on this computer yet; open it once, then try again (or set NGZ_APP)",
        { cause },
      );
    }
    throw new NgzError("APP_NOT_FOUND", `could not read ${file}`, { cause });
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  const note = LaunchNote.safeParse(json);
  if (!note.success) {
    throw new NgzError(
      "APP_NOT_FOUND",
      `${file} is not a note NGZ wrote; open NGZ once to write it again`,
    );
  }
  return note.data;
}

/**
 * NGZ's settings folder, where Electron puts it (`userData`): the app's name in the system's
 * folder for app data. `NGZ_USER_DATA_DIR` moves it, as it does for the app.
 */
export function settingsDir(io: Pick<Io, "env" | "home" | "platform">): string {
  const moved = io.env.NGZ_USER_DATA_DIR;
  if (moved !== undefined && moved !== "") return moved;
  return join(appDataDir(io), APP_FOLDER_NAME);
}

function appDataDir({ env, home, platform }: Pick<Io, "env" | "home" | "platform">): string {
  const set = (value: string | undefined) =>
    value !== undefined && value !== "" ? value : undefined;
  if (platform === "win32") return set(env.APPDATA) ?? join(home, "AppData", "Roaming");
  if (platform === "darwin") return join(home, "Library", "Application Support");
  return set(env.XDG_CONFIG_HOME) ?? join(home, ".config");
}
