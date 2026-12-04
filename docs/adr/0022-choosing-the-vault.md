# ADR-0022: Choosing the vault on first run

- Status: accepted (Mohamed, 2026-12-04: questions answered at the start of M1.6, M1.6a
  merged; the addendum answered at the start of M1.6b)
- Date: 2026-12-04

## Context

M1.6 adds the first-run screen: pick or create a vault folder, type a few project names,
then a guided first entry (SPEC, "First run"). Until now the app opened only the vault in
`NGZ_VAULT` (ADR-0019, decision 1). The spec does not say where a new vault goes, how a
project's slug is typed on this screen, or what becomes of `NGZ_VAULT`.

## Decision

1. **The folder always comes from the system folder dialog,** shown by the main process.
   The page never sends a path: `vault.open` and `vault.create` take only the dialog's title
   (translated by the UI) and, for create, `pick` or `last-picked`, the folder chosen in the
   last dialog. So a page cannot make the app open or write to a folder the user did not pick.
2. **A new vault is made in the folder picked, which must be empty** (Mohamed). The dialog
   can make a new folder. Files an OS adds by itself (`.DS_Store`, `desktop.ini`,
   `Thumbs.db`, `.localized`) do not count. A folder with other files is refused with
   `VAULT_FOLDER_NOT_EMPTY`; one that is already a vault with `VAULT_FILE_EXISTS`.
3. **Opening a folder that is not a vault changes nothing.** The app reports it and whether
   the folder is empty; the UI then offers "Create a vault here" for an empty one.
4. **The chosen vault is remembered** in the app's `settings.json` (`vault`, an absolute
   path), never in the vault. On start the app opens it. If it cannot (a drive not
   connected, a broken ngz.yaml) the first-run screen shows why, and the path stays saved
   until another vault is chosen, so plugging the drive back in is enough.
5. **`NGZ_VAULT` stays, as an override** (Mohamed): when set, the app opens that vault and
   does not remember it, as `NGZ_LANGUAGE` does for the language. Tests and reviews use it.
6. **Switching vaults opens the new one before closing the old,** so a vault that fails to
   open leaves the old one open. A `vault.switched` event tells the UI to read again.
7. **Projects on the first-run screen: a name, with the slug filled in** (Mohamed). Typing
   "Atlas launch" fills in `atlas-launch`, which can be edited. An Arabic name leaves the
   slug empty for the user to type, since a slug is never guessed from Arabic (ADR-0015).
   Saving uses `project.add`, which does what `ngz project add` does.
8. **The projects step and the guided entry follow only a new vault.** Opening an existing
   vault goes straight to the app. The guided entry uses the first project typed (e.g.
   `#atlas !d launch moves to March`) and can be skipped. The model download in the spec's
   first run waits for M3, when there is a model to download.

## Alternatives rejected

- **A path typed or sent by the page:** quicker to test, but any page code could then open
  or write to any folder (ADR-0019 rejected this already).
- **A new vault in any folder, or in a fixed `NGZ` subfolder:** the first mixes the vault
  with unrelated files; the second fixes the name for no gain.
- **Slugs only, or two empty fields:** the first gives plain names, the second is slower.
- **Removing `NGZ_VAULT` from the app:** one way in fewer, but trying the example vault
  would mean changing the saved choice.

## Consequences

ADR-0019's decision 1 is replaced. New calls: `vault.status`, `vault.open`, `vault.create`,
`project.add`; new event `vault.switched`; new error code `VAULT_FOLDER_NOT_EMPTY`. The
vault format does not change. M1.6 is split into M1.6a (these calls) and M1.6b (the screens).

## Addendum: the first-run screens (M1.6b)

Answered by Mohamed on 2026-12-04, at the start of M1.6b.

1. **Keys.** `Mod+O` opens a vault and `Mod+N` makes a new one. After a folder that is not a
   vault but is empty, `Mod+N` makes the vault there. `Mod+Shift+Enter` continues, or skips a
   step. It is the only key free of clashes: `Mod+Enter` is already "save exactly as typed" in
   the entry input. The three are listed under a new group, "When setting up NGZ" (`setup`).
   As in `app`, keys with Ctrl or Cmd also work while typing. Opening and making a vault are
   meant to work anywhere later, to switch vaults; for now they work only on the first-run
   screens. Inside the projects step, Enter alone moves to the next project's name. That is
   moving between fields, as Tab does, so it is not a registry action.
2. **No project typed.** The guided entry then suggests `!d launch moves to March` with no
   `#project`. The entry is saved without a project, and no project is created silently.
3. **Tokens stay in Latin letters.** In Arabic, the suggested entry's words are Arabic and its
   tokens (`#`, `!d`) are not. Example tokens are shown as left-to-right code, never inside a
   translated sentence, so the bidi algorithm cannot reorder them.
4. **Slugs filled in only from Latin names.** Accents are dropped (`Café` → `cafe`). A name
   with any other letters (Arabic, Cyrillic, `ß`) leaves the short name empty, to be typed.
   This applies decision 7 beyond Arabic.
