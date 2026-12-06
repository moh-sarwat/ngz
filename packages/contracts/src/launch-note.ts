// How `ngz capture` starts NGZ (ADR-0031). Each time the app starts it writes where it runs
// from to a small file in its settings folder; the command reads it. Not part of the vault
// format: it lives on this computer, beside the app's settings.
import { z } from "zod";

/** The note's file name, in the app's settings folder (Electron's `userData`). */
export const LAUNCH_NOTE_FILE = "launch.json";

/** Given when starting NGZ, or to the NGZ already running: open the quick-capture window. */
export const CAPTURE_FLAG = "--capture";

/** The folder name Electron gives the app's settings folder: the desktop package's productName. */
export const APP_FOLDER_NAME = "NGZ";

/** The note: the program to run and what it needs before any flag (the app's folder in development). */
export const LaunchNote = z.looseObject({
  exec: z.string().min(1),
  args: z.array(z.string()),
});
export type LaunchNote = z.infer<typeof LaunchNote>;
