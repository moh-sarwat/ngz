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
  /** Why a call failed, by error code. The code itself follows, after `codeLabel`. */
  errors: {
    codeLabel: "Error code:",
    VAULT_NOT_FOUND: "NGZ can't find the vault there. If it's on a drive, connect the drive.",
    VAULT_READ_FAILED: "NGZ couldn't read files in that folder. Check that you can open it.",
    VAULT_WRITE_FAILED: "NGZ couldn't save in that folder. Check that you can write to it.",
    VAULT_FILE_INVALID: "A file in the vault couldn't be read, so NGZ left it untouched.",
    VAULT_FOLDER_NOT_EMPTY: "That folder has other files in it. A new vault needs an empty folder.",
    VAULT_FILE_EXISTS: "That's already taken.",
    VAULT_FILE_CHANGED:
      "The file changed on disk while you were editing, so NGZ didn't save over it. Your text is still here.",
    VAULT_FILE_NOT_FOUND:
      "That entry isn't in the vault any more. It may have been moved or deleted outside NGZ.",
    other: "Something went wrong.",
  },
  /** The capture screen, the app's home (ADR-0023). */
  capture: {
    title: "Capture",
    label: "New entry",
    placeholder: "What happened? #project !type @person ^when",
    /** The chips under the input: what saving would set. */
    chips: {
      label: "What NGZ read",
      project: "Project",
      type: "Type",
      status: "Status",
      person: "Person",
      when: "When",
      due: "Due",
      tag: "Tag",
      /** Read out after a chip the rules found in the words rather than a typed token. */
      found: "(found in the words)",
    },
    /** Each follows the token it is about, kept as typed. */
    hints: {
      PROJECT_NOT_MATCHED: "names no project, or more than one. It stays in the text.",
      TYPE_NOT_MATCHED: "names no type. It stays in the text.",
      STATUS_NOT_READ:
        "needs a status after it: on track, at risk, blocked, paused or done. It stays in the text.",
      RESOLUTION_TYPED: "stays in the text: to resolve an open loop, press X on it in a list.",
      DATE_UNREADABLE: "isn't a date NGZ can read. It stays in the text.",
      DUE_SECOND: "stays in the text: only the first due date counts.",
      DUE_NO_TYPE: "stays in the text: no type is given.",
      DUE_NOT_ON_TYPE: "stays in the text: this type has no due date.",
      /** Before the types that have a due date, like "!a (action) or !w (waiting)". */
      dueUse: "Use",
      or: "or",
      dueNone: "No type in types.yaml has one.",
      /** Before the project suggested, like #harbor. */
      PROJECT_SUGGESTED: "Did you mean this project? It isn't applied:",
      /** Before the type used, like !note. */
      TYPE_DEFAULTED: "No type given, so it's saved as",
    },
    warnings: {
      PEOPLE_UNREADABLE: "people.yaml couldn't be read, so every @mention counts as a new person:",
      PEOPLE_NOT_SAVED: "The entry is saved, but people.yaml wasn't updated:",
      INDEX_NOT_UPDATED: "The entry is saved, but the search index wasn't updated:",
    },
    /** The list under the input while a #, ! or @ token is typed (M1.7c). */
    suggestions: {
      label: "Suggestions",
      /** Before the keys that put the chosen one in the text. */
      choose: "Choose",
      hide: "Hide",
    },
    /** "Create project X?" (docs/SPEC.md "Learning from corrections"). */
    newProject: {
      /** Before the name typed after #. */
      offer: "No project has this name. Create it?",
      create: "Create the project and save",
      /** Before the project's name, when no short name could be filled in. */
      slugFor: "Short name, in English letters, for",
      cancel: "Cancel",
    },
    saved: {
      /** Before the project's #slug. */
      inProject: "Saved in",
      inbox: "Saved in the Inbox.",
      /** After an edit (ADR-0023 §4). Before the project's #slug. */
      editInProject: "Edit saved in",
      editInbox: "Edit saved in the Inbox.",
      unchanged: "Nothing changed, so the entry was left as it was.",
    },
    /** Editing the newest entry with ↑ (ADR-0023 §4). Each is followed by its key. */
    editing: {
      notice: "Editing your last entry.",
      /** After E on an entry in a list (ADR-0024). */
      noticeList: "Editing the entry you chose.",
      save: "Save over it",
      cancel: "Cancel",
      nothing: "There's no entry to edit yet.",
      /** E pressed on a list item while the input holds text; nothing is replaced. */
      inputBusy: "Save or clear what's in the input first, then press E again.",
    },
    /** The list under the input: logged today or happened today. */
    today: {
      title: "Today",
      empty: "Nothing logged today yet.",
      inbox: "Inbox",
      /** Read out for the entry being edited. */
      editing: "(editing)",
    },
  },
  /** Lists of entries (ADR-0024). */
  list: {
    /** The fields of an entry opened in place with Enter. */
    details: {
      type: "Type",
      project: "Project",
      inbox: "Inbox",
      occurred: "Happened",
      created: "Logged",
      due: "Due",
      owner: "Owner",
      people: "People",
      tags: "Tags",
    },
    /** The box under an entry that X, T, P or D opens (ADR-0024). */
    panel: {
      save: "Save",
      cancel: "Cancel",
    },
    /** X: resolve an open loop with a note. */
    resolve: {
      label: "How was it resolved?",
      placeholder: "Leave it empty to just mark it resolved",
      /** The note saved when the box is left empty; the loop's first line follows. */
      fallback: "Resolved: {{line}}",
      notOpen: "Only an open loop can be resolved, and this entry isn't one.",
    },
    /** T: change the type. */
    changeType: {
      label: "Change the type",
      /** Press the letter beside a type to pick it. */
      help: "Press a type's letter, or use the arrows and Enter.",
      system: "This entry's type can't be changed.",
    },
    /** P: move to another project. */
    changeProject: {
      label: "Move to project",
      inbox: "No project (Inbox)",
      none: "No project matches.",
    },
    /** D: change the due date, or when it happened. */
    changeDate: {
      due: "Due date",
      occurred: "When it happened",
      placeholder: "today, tomorrow, fri, 12-10…",
      unreadable: "NGZ can't read that as a date.",
      empty: "Type a date first.",
      clearsDue: "Leave it empty to remove the due date.",
    },
    /** Del: move to the trash, with an undo toast (M1.8c). */
    trash: {
      done: "Moved to the trash.",
      undo: "Undo",
    },
  },
  /** The bar at the top that goes between screens; each button shows its keys. */
  /** The quick-capture window, opened from any app (ADR-0029). */
  quick: {
    /** The window's title, seen when switching windows. */
    title: "NGZ quick capture",
    /** Before the key that saves. */
    save: "Save",
    /** Before Esc, while the line is being written. */
    cancel: "Cancel",
    /** Before Esc, once saved with something to read. */
    close: "Close",
  },
  nav: {
    label: "Screens",
    /** Opens the command palette; its keys follow. */
    palette: "Commands",
    capture: "Capture",
    /** Opens the project picker. */
    projects: "Projects",
    timeline: "Timeline",
    search: "Search",
    inbox: "Inbox",
    /** Beside "Inbox" while entries wait there: how many. */
    inboxCount: "{{n}} waiting",
    /** Shown only while the vault has Problems; the count follows. */
    problems: "Problems:",
  },
  /**
   * Git backup in the app (ADR-0032, M1.13b): the line under the top bar after the backup
   * key, and the warning there while commits are failing.
   */
  backup: {
    turningOn: "Turning Git backup on…",
    on: "Git backup is on. NGZ commits the vault a minute after each change, on this computer only.",
    off: "Git backup is off. The backups made so far stay in the vault's Git history.",
    /** Before the reason it couldn't turn on. */
    failedTitle: "Git backup couldn't turn on.",
    failed: {
      GIT_NOT_FOUND:
        "Git isn't installed on this computer, or NGZ can't find it. Install Git, then turn backup on again.",
      GIT_NESTED_REPO:
        "This vault is a folder inside another Git repository. Git backup works only when the vault is a repository of its own.",
      GIT_FAILED: "Git couldn't make the first backup.",
      other: "Something went wrong.",
    },
    /** Before Git's own words, which follow in English as Git wrote them. */
    gitSaid: "Git said:",
    /** While commits are failing. Saving goes on. */
    failing:
      "Git backup is failing. Your entries are still saved; NGZ tries the backup again every minute.",
    /** At the end of the failing warning; the backup key follows. */
    turnOff: "To stop backing up, press",
  },
  /** The Inbox (`g i`, ADR-0028 §2): entries with no project. */
  inbox: {
    title: "Inbox",
    /** Read out before the list. */
    list: "Entries with no project, by day",
    /** P is the key that gives an entry a project; its keys follow. */
    help: "These entries have no project yet. Give one a project with",
    empty: "Nothing waiting. Every entry has a project.",
  },
  /** Problems (`g x`, ADR-0028 §3): vault files NGZ couldn't read, or flags on files it did. */
  problems: {
    title: "Problems",
    list: "Files with problems",
    help: "NGZ never changes these files. Open one, fix it by hand, and it leaves this list when saved.",
    empty: "No problems. Every file in the vault reads fine.",
    /** The button on each row; its keys follow. */
    reveal: "Show in folder",
    /** Before the parser's own words, kept in English as `ngz doctor` prints them. */
    detail: "Details:",
    /** A file NGZ left out, and one it still uses. */
    unusable: "Left out until fixed.",
    flagged: "Still used; fix when you can.",
    /** One plain sentence per Problem code (docs/VAULT_FORMAT.md §10). */
    codes: {
      FILE_MISSING: "A file the vault needs is missing.",
      FRONTMATTER_MISSING: "The file doesn't start with a --- block of fields.",
      YAML_INVALID: "The fields at the top can't be read: a typo in the YAML.",
      SCHEMA_INVALID: "A field has a value NGZ doesn't accept.",
      VERSION_TOO_NEW: "It was written by a newer NGZ. Update the app to read it.",
      TYPE_UNKNOWN: "Its type isn't in types.yaml.",
      PROJECT_MISSING: "Its project has no file in projects/.",
      PERSON_UNKNOWN: "It names a person who isn't in people.yaml.",
      FIELD_NOT_ALLOWED: "It has an owner or due date its type doesn't take.",
      SLUG_MISMATCH: "The project's short name differs from its file name.",
      DUPLICATE_ID: "Another entry file has the same id, maybe a sync copy.",
    },
  },
  /** The command palette (Ctrl/Cmd+K, ADR-0028 §4): commands, projects, then a search. */
  palette: {
    title: "Command palette",
    placeholder: "Type a command, a project, or words to search for",
    /** Headings above the two groups of rows. */
    commands: "Commands",
    projects: "Projects",
    /** The last row once something is typed; the typed text follows. */
    searchFor: "Search entries for",
    /** The projects couldn't be read; why follows, with its code. */
    projectsFailed: "NGZ couldn't list the projects, so only commands are shown.",
    /** Before the key that runs the highlighted row. */
    run: "Run",
    close: "Close",
  },
  /** Search (`/`, ADR-0028): entries by the words in them. */
  search: {
    title: "Search",
    label: "Find",
    placeholder: "Words from an entry, in English or Arabic",
    /** Read out before the list of results. */
    list: "Matching entries by day",
    empty:
      "Type words to find the entries that have them all. Arabic matches with or without ال, diacritics or hamza forms.",
    none: "No entry has all of these words.",
    count: "Entries found: {{n}}",
    /** More matches than the 1000 shown. */
    capped: "Showing the newest {{shown}} of {{total}}",
    /** Entry files NGZ couldn't parse whose text matches; they are listed in Problems. */
    unreadable: "Files NGZ couldn't read also match: {{n}}. Fix them to see them here.",
  },
  /** The timeline (`g t`, ADR-0026): every entry by day. */
  timeline: {
    title: "Timeline",
    /** Before the two buttons that order the days; W switches. */
    order: "Days by",
    happened: "When it happened",
    logged: "When logged",
    /** Read out before the list of days. */
    list: "Entries by day",
    empty: "Nothing logged yet.",
    /** The filter box above the days (M1.10b): F puts the cursor in it. */
    filter: {
      label: "Filter",
      placeholder: "#project !type @person",
      clear: "Clear",
      /** When the filter leaves some out. */
      count: "Showing {{shown}} of {{total}}",
      none: "Nothing matches this filter.",
      /** After a token or words the filter can't use, which it leaves out. */
      notes: {
        project: "isn't a project, so it's left out.",
        type: "isn't a type, so it's left out.",
        person: "isn't a person, so it's left out.",
        words: "Only #project, !type and @person filter here. Search (/) finds words.",
      },
    },
  },
  /** The project screen and the `g p` picker (ADR-0025). */
  project: {
    picker: {
      title: "Go to a project",
      placeholder: "Type a name, short name or alias",
      none: "No project matches.",
      empty: "No projects yet. Type # and a name in a new entry to make one.",
      open: "Open",
      close: "Close",
      /** The button that opens the new-project box; its keys follow. */
      add: "New project",
    },
    /** R on the project screen: the button beside the name; its keys follow. */
    renameButton: "Rename",
    /** The box that adds or renames a project (ADR-0025 §4). */
    form: {
      addLabel: "New project",
      renameLabel: "Rename the project",
      name: "Project name",
      slug: "Short name",
      nameMissing: "Type a name.",
      slugMissing: "Type a short name in English letters, like atlas-launch.",
      slugRule: "Use lowercase a-z, 0-9 and single hyphens, up to 40 characters.",
      slugHelp:
        "You write the short name after #. Changing it rewrites every entry in the project.",
      /** Before a new short name is saved; the old and new #names follow. */
      confirm: "Change the short name? Entries to rewrite: {{count}}.",
      /** The old #name follows. */
      keepsAlias: "A list of the changed files is kept, and the old short name still works:",
      rename: "Rename",
      back: "Back",
    },
    /** A project's status, from its latest status entry. */
    status: {
      "on-track": "On track",
      "at-risk": "At risk",
      blocked: "Blocked",
      paused: "Paused",
      done: "Done",
      unset: "No status yet",
    },
    archived: "Archived",
    /** After the status; the date it was set in words. */
    statusSet: "Set {{date}}",
    /** Read out before the counts, like "Blocker 2 · Risk 1". */
    loops: "Open loops",
    noLoops: "No open loops.",
    nextActions: "Next actions",
    decisions: "Last decisions",
    /** A next action's due date, `YYYY-MM-DD`. */
    due: "Due {{date}}",
    overdue: "Overdue, {{date}}",
    noDue: "No due date",
    /** Read out before the list of next actions, decisions and days. */
    list: "Status card and timeline",
    empty: "Nothing logged in this project yet.",
    gone: "This project isn't in the vault any more. It may have been renamed or moved outside NGZ.",
    /** Before the keys that open the picker. */
    pickAnother: "Pick another with",
    /** S: set the status, then an optional note (ADR-0025 §3). */
    setStatus: {
      /** The button beside the status line; its keys follow. */
      button: "Set status",
      label: "Set the status",
      help: "Press a status's number, or use the arrows and Enter.",
      /** The note box, after a status is picked. */
      note: "{{status}}: why? (optional)",
      placeholder: "Leave it empty to just set the status",
      /** The note saved when the box is left empty. */
      fallback: "Status: {{status}}",
    },
  },
  /** What Ctrl/Cmd+Z took back, or why it couldn't (ADR-0024 §5). */
  undo: {
    trash: "Put back from the trash.",
    change: {
      type: "Type changed back.",
      project: "Moved back to its project.",
      due: "Due date changed back.",
      occurred: "Date changed back.",
    },
    edit: "Edit undone.",
    resolve: "Open again. Its resolution is in the trash.",
    status: "Status set back. The status entry is in the trash.",
    nothing: "Nothing to undo.",
    failed: {
      VAULT_FILE_CHANGED: "Can't undo: the file changed since, so NGZ left it as it is.",
      VAULT_FILE_NOT_FOUND: "Can't undo: the entry isn't in the vault any more.",
      VAULT_FILE_EXISTS:
        "Can't undo: another file is where the entry was. The entry is still in the trash.",
      other: "Undo didn't work. Press it again to retry.",
    },
  },
  /** The first-run screens (docs/SPEC.md "First run", ADR-0022). */
  firstRun: {
    welcome: {
      intro:
        "NGZ keeps your project log in a folder of plain Markdown files, called a vault. Open the one you have, or make a new one.",
      open: "Open a vault",
      create: "Make a new vault",
      /** The title of the system folder dialog. */
      openDialog: "Open a vault",
      createDialog: "Choose an empty folder for the new vault",
      /** The folder's path follows each of these. */
      notAVault: "This folder isn't a vault yet:",
      emptyCanCreate: "It's empty, so NGZ can make it one.",
      notEmpty: "It has other files in it. Pick an empty folder for a new vault.",
      createHere: "Make a vault here",
      failed: "NGZ couldn't open your vault:",
      failedHelp:
        "If it's on a drive that isn't connected, connect it and restart NGZ. Or open or make another vault.",
    },
    projects: {
      title: "Your projects",
      intro: "Type a few projects you're working on.",
      /** Before an example token, like #atlas-launch. */
      tokenHint: "To file an entry under a project, write its short name after #, like",
      name: "Project name",
      slug: "Short name",
      /** Below a short name that can't be used. */
      slugRule: "Use lowercase a-z, 0-9 and single hyphens, up to 40 characters.",
      slugMissing: "Type a short name in English letters, like atlas-launch.",
      slugTwice: "Two projects have this short name.",
      saved: "Saved",
      continue: "Continue",
      skip: "Skip",
      /** Before the keys that continue. */
      keysHint: "Enter goes to the next project.",
    },
    entry: {
      title: "Your first entry",
      intro: "Type one line and press Enter. Tokens tell NGZ what it is:",
      /** Beside each example token. Tokens stay in Latin letters in every language. */
      tokens: {
        project: "the project",
        type: "the type: d is a decision",
        person: "a person",
        date: "when it happened",
      },
      label: "Entry",
      /** The text after the tokens in the suggested entry. */
      example: "launch moves to March",
      save: "Save",
      skip: "Skip",
      /** After the entry is saved; its path follows. */
      saved: "Saved to",
      continue: "Continue",
    },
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
      timeline: "On the timeline",
      problems: "On Problems",
      review: "In review",
      setup: "When setting up NGZ",
    },
    /** One name per action in the shortcut registry (packages/contracts/src/shortcuts.ts). */
    actions: {
      capture: { quick: "Quick capture" },
      palette: { open: "Command palette" },
      search: { open: "Search" },
      help: { shortcuts: "Show these shortcuts" },
      dialog: { close: "Close a window like this one, or fold an open entry" },
      input: {
        focus: "Go to the input",
        leave: "Leave the input, cancel an edit, or hide suggestions",
      },
      go: {
        capture: "Go to Capture",
        project: "Go to a project",
        timeline: "Go to Timeline",
        inbox: "Go to the Inbox",
        problems: "Go to Problems",
      },
      language: { switch: "Switch between English and Arabic" },
      app: { quit: "Quit NGZ" },
      backup: { toggle: "Turn Git backup on or off" },
      undo: "Undo",
      entry: {
        save: "Save, or choose the highlighted suggestion",
        newLine: "New line",
        acceptChips: "Choose the highlighted suggestion, or accept the suggested chips",
        saveAsTyped: "Save exactly as typed, without AI",
        editLast: "Edit your last entry (input empty)",
        createProject: "Create a project: the one named after #, or in the project list",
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
      project: { setStatus: "Set the project's status", rename: "Rename the project" },
      timeline: {
        when: "Switch between when it happened and when logged",
        filter: "Filter by #project, !type or @person",
        clearFilter: "Clear the filter",
      },
      problems: { reveal: "Show the file in its folder" },
      vault: { open: "Open a vault", create: "Make a new vault" },
      setup: { continue: "Continue, or skip this step" },
    },
    warnings: {
      /** Above the list of remaps in ngz.yaml that were not used. */
      title: "Some shortcuts in ngz.yaml weren't used. Those actions keep their usual keys:",
      UNKNOWN_ACTION: "there's no action with this name.",
      UNREADABLE_KEYS:
        "NGZ can't read these keys. Write them as on an English keyboard, like Ctrl+K or G P.",
      /** The name of the action that has the keys follows this text. */
      KEYS_TAKEN: "these keys already belong to",
      GLOBAL_NEEDS_MODIFIER:
        "this key works from every app, so it needs Ctrl, Alt or Cmd and one other key, like Ctrl+Alt+N.",
      /** The quick-capture key, as written, follows this text. */
      quickTaken:
        "Quick capture is off: another app or the system already uses its key. Choose another key for capture.quick under shortcuts in ngz.yaml. The key:",
    },
  },
} as const;

/** The shape every language must fill: the same keys, each a string. */
export type Messages = Strings<typeof en>;

type Strings<T> = { readonly [K in keyof T]: T[K] extends string ? string : Strings<T[K]> };
