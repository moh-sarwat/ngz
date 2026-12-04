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
} as const;

/** The shape every language must fill: the same keys, each a string. */
export type Messages = Strings<typeof en>;

type Strings<T> = { readonly [K in keyof T]: T[K] extends string ? string : Strings<T[K]> };
