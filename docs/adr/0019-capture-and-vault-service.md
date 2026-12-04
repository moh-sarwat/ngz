# ADR-0019: Shared capture and the vault service in the app

- Status: proposed (written at the M1.3 review; accepted when Mohamed merges the M1.3 PR)
- Decision 1 replaced by ADR-0022 (M1.6)
- Date: 2026-12-03

## Context

M1.3 moves `ngz add`'s steps into one function the CLI and the app share, and gives the app
one index kept current by a file watcher. Several choices came up that the spec and earlier
ADRs do not settle. The first was decided by Mohamed when the task started.

## Decision

1. **Until the first-run screen (M1.6), the app opens the vault in `NGZ_VAULT`**, the
   variable the CLI already reads. With none set, or one that cannot be opened, the app starts
   without a vault and calls that need one return `VAULT_NOT_OPEN`. No call that opens a
   folder chosen by the page is added. (Mohamed, 2026-12-03.)
2. **Capture reports hints and warnings as codes, not sentences** (`PROJECT_NOT_MATCHED`,
   `DUE_NOT_ON_TYPE`, `PEOPLE_NOT_SAVED`…), defined once in `contracts/src/capture.ts`. The
   CLI turns them into the same English as before; the app will translate them (M1.7).
3. **The index is not part of the save.** `captureEntry` saves the entry and updates
   people.yaml; the caller updates the index. The CLI opens the index for one save; the app
   keeps it open and updates it before the call returns, so the UI can read the new entry at
   once. A failed index update is the warning `INDEX_NOT_UPDATED`, never a lost entry.
4. **The watcher reports every change, the app's own saves included.** A save is indexed
   when it is made and again when the watcher sees it a moment later. Updating the index from
   the same file changes nothing, so this costs a few milliseconds and needs no list of
   "our own" files that could hide a real change made just after.
5. **The watcher skips `.ngz/`, `.trash/` and `.git/`** and groups changes over 100 ms. It
   watches the whole vault folder, so a new root file or folder is seen too. On opening, the
   app starts watching first and then catches the index up, because on macOS a new watcher
   can miss changes made in its first moments (seen in CI). A change made while the app opens
   is then caught by one or the other. Also on macOS, a file created and removed by another
   program within a few milliseconds can go unreported; a reindex (`ngz reindex`, or the
   app's catch-up on its next start) fixes the index.
6. **When types.yaml (or ngz.yaml) breaks while the app runs, saving goes on with the
   settings read last.** The problem is logged. The CLI, which reads
   the settings fresh for each save, still refuses to save with a broken types.yaml. The app
   keeps a line the user typed rather than refuse it over a file being edited.
7. **On quit, the app closes the watcher and the index, then exits.** It does this in
   `will-quit` and ends with `app.exit(0)`, since a second `app.quit()` from there was
   sometimes ignored and left the app running.

## Alternatives rejected

- **A temporary `vault.open` call:** quicker to try by hand, but the page could open any
  folder, and M1.6 would have to remove or redesign it.
- **English hint text from the parser:** simplest for the CLI, but the app could not show
  hints in Arabic.
- **Skipping the app's own saves in the watcher:** saves one index update per save, but a
  change made by another program right after a save could be missed.
- **Refusing to save in the app when types.yaml breaks:** matches the CLI, but a line typed
  while types.yaml is half-edited in another program would be lost.
- **chokidar 6:** the newest release, but CLAUDE.md approves v4; moving to it is a separate
  decision.

## Consequences

`ngz add` output is unchanged (tests pin the wording). The save path in the app is timed by
`capture.perf.ts`: median 12.6 ms, p95 15.7 ms on a Windows laptop (limit 50 ms). M1.6
replaces `NGZ_VAULT` in the app with a vault chosen on the first-run screen and kept in the
app's settings.
