// The note shown the first time the main window is closed (ADR-0029): NGZ keeps running, how
// to get it back, and how to quit. It offers Quit right there, for someone who meant to.
// No Electron here: index.ts passes in the dialog.
import type { AppSettingsFile } from "@ngz/contracts";
import type { TFunction } from "i18next";

export interface NoteDialog {
  /** Shows a message box; resolves with the index of the button pressed. */
  show(options: {
    title: string;
    message: string;
    detail: string;
    buttons: string[];
    defaultId: number;
    cancelId: number;
  }): Promise<number>;
}

/** The part of AppSettingsStore this needs. */
export interface NoteSettings {
  read(): Promise<AppSettingsFile>;
  update(changes: { closeNoteShown: boolean }): Promise<AppSettingsFile>;
}

const QUIT_BUTTON = 1;

/**
 * Shows the note unless it was shown before, and remembers that it was. Resolves with `quit`
 * when Quit was pressed, else `keep`. A setting that can't be saved is logged; the note may
 * then show again next time, which is better than never.
 */
export async function closeNoteOnce(options: {
  settings: NoteSettings;
  dialog: NoteDialog;
  t: TFunction;
  quickKey: string;
  quitKey: string;
  log: (message: string, error: unknown) => void;
}): Promise<"quit" | "keep"> {
  const { settings, dialog, t, log } = options;
  if ((await settings.read()).closeNoteShown === true) return "keep";
  try {
    await settings.update({ closeNoteShown: true });
  } catch (error) {
    log("could not remember that the close note was shown", error);
  }
  const pressed = await dialog.show({
    title: t("closeNote.title"),
    message: t("closeNote.message", { quickKey: options.quickKey }),
    detail: t("closeNote.detail", { quitKey: options.quitKey }),
    buttons: [t("closeNote.ok"), t("closeNote.quit")],
    defaultId: 0,
    cancelId: 0,
  });
  return pressed === QUIT_BUTTON ? "quit" : "keep";
}
