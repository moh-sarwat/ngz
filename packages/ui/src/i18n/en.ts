// English UI strings. Every string the UI shows lives here and in ar.ts (CLAUDE.md hard
// rule 7). ar.ts is typed from this file, so a key missing in Arabic fails the typecheck.
export const en = {
  app: {
    /** The product name. Kept in Latin letters in both languages. */
    name: "NGZ",
  },
  appInfo: {
    /** The page runs without the desktop app's bridge (e.g. opened in a plain browser). */
    noBridge: "NGZ can't reach its own background process. Restart the app.",
    /** A call to the main process failed; the error code follows this text. */
    failed: "NGZ couldn't load its details. Error code:",
  },
  shortcuts: {
    /** The cheat sheet that `?` opens. */
    sheet: {
      title: "Keyboard shortcuts",
      /** The first half of "Press ? to see every shortcut."; the key sits between the halves. */
      hintBefore: "Press",
      hintAfter: "to see every shortcut.",
      layout: "The keys stay in the same place with an Arabic keyboard layout.",
      close: "Close",
      /** Shown between two keys pressed one after the other, as in "G then P". */
      thenWord: "then",
      /** Beside keys the user set in ngz.yaml. */
      remapped: "set in ngz.yaml",
    },
    /** Where a group of shortcuts works. */
    where: {
      global: "From any app",
      app: "Anywhere in NGZ",
      input: "While typing an entry",
      list: "In a list",
      project: "On a project",
      review: "In review",
    },
    /** One name per action in the shortcut registry (packages/contracts/src/shortcuts.ts). */
    actions: {
      capture: { quick: "Quick capture" },
      palette: { open: "Command palette" },
      search: { open: "Search" },
      help: { shortcuts: "Show these shortcuts" },
      dialog: { close: "Close a window like this one" },
      input: { focus: "Go to the input", leave: "Leave the input" },
      go: { capture: "Go to Capture", project: "Go to a project", timeline: "Go to Timeline" },
      language: { switch: "Switch between English and Arabic" },
      undo: "Undo",
      entry: {
        save: "Save",
        newLine: "New line",
        acceptChips: "Accept the suggested chips",
        saveAsTyped: "Save exactly as typed, without AI",
        editLast: "Edit your last entry (input empty)",
      },
      list: {
        next: "Next item",
        previous: "Previous item",
        open: "Open the item",
        edit: "Edit",
        resolve: "Resolve an open loop",
        changeType: "Change the type",
        changeProject: "Change the project",
        changeDate: "Change the date",
        trash: "Move to trash",
      },
      project: { setStatus: "Set the project's status" },
    },
    warnings: {
      /** Above the list of remaps in ngz.yaml that were not used. */
      title: "Some shortcuts in ngz.yaml weren't used. Those actions keep their usual keys:",
      UNKNOWN_ACTION: "there's no action with this name.",
      UNREADABLE_KEYS:
        "NGZ can't read these keys. Write them as on an English keyboard, like Ctrl+K or G P.",
      /** The name of the action that has the keys follows this text. */
      KEYS_TAKEN: "these keys already belong to",
    },
  },
} as const;

/** The shape every language must fill: the same keys, each a string. */
export type Messages = Strings<typeof en>;

type Strings<T> = { readonly [K in keyof T]: T[K] extends string ? string : Strings<T[K]> };
