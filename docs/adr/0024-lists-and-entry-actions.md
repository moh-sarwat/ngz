# ADR-0024: Lists and entry actions

- Status: accepted (Mohamed, 2026-12-05: questions answered at the start of M1.8)
- Date: 2026-12-05

## Context

M1.8 gives every list of entries its keys (SPEC, "UX & keyboard"): `j`/`k` move, `Enter`
opens, `e` edits, `x` resolves an open loop, `t`/`p`/`d` change type, project and date, and
`Del` moves to the trash with an undo toast. `Ctrl/Cmd+Z` undoes. The spec doesn't say what
"open" shows when there is no detail screen, what undo covers besides the trash, what a
`resolution` entry says, or which date `d` changes. M1.8 is split into three PRs: moving
through lists (M1.8a), changing entries (M1.8b), and trash and undo (M1.8c).

## Decision

1. **`Enter` opens an entry in place** (Mohamed). The row grows to show all of the text,
   then every field the entry has: type, project, when it happened, when it was logged,
   due, owner, people, tags. `Enter` again, or `Esc`, folds it. One entry is open at a
   time. The spec's "an entry is one line in a list and expands" says the same.
2. **One shared list** (`packages/ui/src/lists/`). Today's entries use it now, and the
   project screen and timeline will use it later. Only rows near the screen are in the page
   (TanStack Virtual, on the approved list). The list scrolls with the page.
3. **The keys:**
   - `j`/`k` from anywhere outside an input bring focus into the list, on the entry left
     last. `Esc` leaves the input first.
   - `Enter` and `e` act only while focus is in the list, so they never take a key from a
     focused button.
   - Only the active row can be reached with `Tab`.
   - If the focused entry disappears (trashed or moved elsewhere), focus goes to the entry
     now in its place.
4. **`e` opens the entry in the capture input**, the same way `↑` opens the newest one
   (ADR-0023 §4). A new call, `entry.read`, reads any entry by path. `e` never replaces
   text already in the input: it asks you to save or clear it first. An entry that is gone
   says `VAULT_FILE_NOT_FOUND`, not `VAULT_FILE_INVALID`.
5. **Undo covers every list action** (Mohamed): trash, resolve, the type, project and date
   changes, and edits made in this session, newest first. The history clears when the app
   closes or another vault opens. An undo stops, and says why, if the file changed since the
   action. (M1.8c.)
6. **`x` asks for an optional note** (Mohamed). A one-line box asks "How was it resolved?".
   `Enter` saves a `resolution` entry with `resolves` set to the loop's id. Left empty, the
   text is "Resolved: <the loop's first line>" in the app's language. (M1.8b.)
7. **`d` changes the due date on types that have one** (Mohamed): actions and waiting items
   out of the box, or any type whose `fields` include `due`. On every other type it changes
   when the entry happened. File names never change (VAULT_FORMAT §3). (M1.8b.)

## Alternatives rejected

- **A side panel for the opened entry:** uses more screen and is more work for no gain yet.
- **`Enter` the same as `e`:** no way to just read a long entry.
- **Undo for the trash only:** a wrong `t`, `p`, `d` or `x` would have to be fixed by hand.
- **`x` saving at once, or with no text:** no way to note how it ended, or a file that
  reads as empty outside NGZ.
- **`d` always changing when it happened:** due dates matter most on actions and waiting
  items, and would need a full edit with `e`.
- **A list that scrolls inside its own box:** two scroll bars on one screen.

## Consequences

- `@tanstack/react-virtual` 3.14.32 joins `@ngz/ui` (ADR-0001).
- `entry.read` is added to the bridge.
- The `Esc` action (`dialog.close`) also folds an open entry, and its label says so.
- Undo needs a way to put a file back from `.trash/`. M1.8c adds it to `core`.
