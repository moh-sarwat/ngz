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
export const AppSettingsFile = z.looseObject({ language: UiLanguage.optional() });
export type AppSettingsFile = z.infer<typeof AppSettingsFile>;
