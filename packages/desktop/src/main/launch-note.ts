// `ngz capture` (ADR-0031): each time NGZ starts it leaves a note in its settings folder saying
// where it runs from, so the command can start it. `--capture` asks for the quick-capture
// window, at start or from a second launch. No Electron here: index.ts passes in what it needs.
import { mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CAPTURE_FLAG, LAUNCH_NOTE_FILE, type LaunchNote } from "@ngz/contracts";

/** Writes the note, replacing the last one whole, so a reader never sees half a file. */
export async function writeLaunchNote(
  settingsDir: string,
  note: { exec: string; args: readonly string[] },
): Promise<void> {
  await mkdir(settingsDir, { recursive: true });
  const file = join(settingsDir, LAUNCH_NOTE_FILE);
  const temp = `${file}.${process.pid}.tmp`;
  const body: LaunchNote = { exec: note.exec, args: [...note.args] };
  await writeFile(temp, `${JSON.stringify(body, null, 2)}\n`, "utf8");
  await rename(temp, file);
}

/** True when this start's command line asks for quick capture. */
export function wantsCapture(argv: readonly string[]): boolean {
  return argv.includes(CAPTURE_FLAG);
}

/** What a second launch hands the NGZ already running, beside its command line. */
export interface LaunchData {
  capture: boolean;
}

/**
 * True when a second launch asked for quick capture. Electron warns that the command line it
 * passes on may be changed by Chromium, so the launch also says so in `additionalData`.
 */
export function secondLaunchWantsCapture(argv: readonly string[], data: unknown): boolean {
  const said = typeof data === "object" && data !== null && "capture" in data && data.capture;
  return said === true || wantsCapture(argv);
}
