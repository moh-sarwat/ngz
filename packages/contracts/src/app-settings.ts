// The app's own settings (ADR-0020), kept in the app's settings folder on this computer,
// never in the vault. Not part of the vault format.
import { z } from "zod";

/** The languages the UI is translated into. */
export const UiLanguage = z.enum(["en", "ar"]);
export type UiLanguage = z.infer<typeof UiLanguage>;

/**
 * The settings file. Keys this version does not know are kept, so an older app never drops
 * a setting a newer one wrote.
 */
export const AppSettingsFile = z.looseObject({
  language: UiLanguage.optional(),
  /** The vault to open at start: an absolute folder path on this computer (ADR-0022). */
  vault: z.string().min(1).optional(),
  /**
   * True once the note "NGZ is still running" has been shown, the first time the main window
   * was closed (ADR-0029). Starting at login is not kept here: the system holds that.
   */
  closeNoteShown: z.boolean().optional(),
  /** The vault folders with Git backup on (ADR-0032), as absolute paths on this computer. */
  gitBackup: z.array(z.string().min(1)).optional(),
});
export type AppSettingsFile = z.infer<typeof AppSettingsFile>;
