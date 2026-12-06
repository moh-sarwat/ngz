// The main process's own words, in English: the tray menu and the note shown the first time
// the main window is closed (ADR-0029). The UI's words are in packages/ui/src/i18n.
export const en = {
  tray: {
    tooltip: "NGZ",
    open: "Open NGZ",
    quick: "Quick capture",
    startAtLogin: "Start NGZ when I log in",
    quit: "Quit NGZ",
  },
  closeNote: {
    title: "NGZ is still running",
    message: "NGZ is still running, so {{quickKey}} still opens quick capture from any app.",
    detail:
      "Open the window again from the NGZ icon in the tray, or by starting NGZ. To quit, press {{quitKey}} in NGZ or choose Quit NGZ from the tray menu.",
    ok: "OK",
    quit: "Quit NGZ",
  },
};

/** The shape every language follows. */
export type MainStrings = typeof en;
