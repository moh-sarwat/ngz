// The main process's own words, in English: the tray menu, the note shown the first time
// the main window is closed (ADR-0029) and why Git backup couldn't turn on (ADR-0032). The UI's words are in packages/ui/src/i18n.
export const en = {
  tray: {
    tooltip: "NGZ",
    open: "Open NGZ",
    quick: "Quick capture",
    startAtLogin: "Start NGZ when I log in",
    gitBackup: "Back up with Git",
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
  backupFailed: {
    title: "Git backup couldn't turn on",
    GIT_NOT_FOUND:
      "Git isn't installed on this computer, or NGZ can't find it. Install Git, then turn backup on again.",
    GIT_NESTED_REPO:
      "This vault is a folder inside another Git repository. Git backup works only when the vault is a repository of its own.",
    GIT_FAILED: "Git couldn't make the first backup.",
    other: "Something went wrong.",
    ok: "OK",
  },
};

/** The shape every language follows. */
export type MainStrings = typeof en;
