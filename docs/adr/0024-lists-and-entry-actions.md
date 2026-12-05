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

## Addendum: changing entries (M1.8b)

Mohamed answered three questions at the start of M1.8b (2026-12-05). The answers and the
smaller choices made with them:

1. **`t` and `p` open a small list under the entry** (Mohamed). `t` lists the types in
   types.yaml's order with the current one chosen. A type's letter picks it at once, by
   physical key, so it works on an Arabic layout. The arrows and `Enter` pick too. `p` lists
   "No project (Inbox)" first, then the projects not archived, by name. Typing filters by
   name or slug, ignoring case and diacritics. Every letter pressed in `t`'s list stays in it,
   so `j` or `e` there neither move the list nor edit.
2. **`d` takes typed words and shows the date it read** (Mohamed). The words are those `^`
   reads (past) or `due:` reads (future), English and Arabic, through a new `entry.readDate`
   call on each keystroke. The date shows in words in the app's language. On a type with a
   due date, `Enter` on an empty box removes the due date. On other types, a date with no
   time keeps the entry's clock time.
3. **Changing the type keeps owner and due** (Mohamed). When the new type has no use for
   them, Problems lists the entry (`FIELD_NOT_ALLOWED`, as core already checks). Changing
   back loses nothing.
4. **Enter saves and Esc cancels, through the registry.** Boxes with a text field use the
   capture input's `entry.save` and `input.leave` keys, and `t`'s list uses `list.open` and
   `dialog.close`. A remap of those keys applies here too. The arrows move only inside a box.
5. **A change writes one field and sets `edited`.** `parse` is left alone: reviewing guessed
   fields comes with the review queue (M3). A value that is already there writes nothing.
   System types (`status`, `resolution`) are not offered and cannot be changed. The file name
   never changes.
6. **`x` and `t` explain a refusal under the entry.** `x` on an entry that is not an open
   loop, or `t` on a system type, shows one line saying why and opens no box.
7. **Colour marks open loops in lists** (SPEC "UX & keyboard"): the type label of an open
   loop is in the accent colour. List entries now carry `open`.

New bridge calls: `entry.choices`, `entry.readDate`, `entry.change`, `entry.resolve`. The
vault format is unchanged.

## Addendum: trash and undo (M1.8c)

Mohamed answered three questions at the start of M1.8c (2026-12-05). The answers and the
smaller choices made with them:

1. **In a text box, `Ctrl/Cmd+Z` undoes typing** (Mohamed). NGZ's undo works only outside
   text boxes, as in most apps. The registry leaves the `undo` action's keys to text boxes,
   including after a remap.
2. **Only `Del` shows a toast with an Undo button** (Mohamed), as the spec says: the entry
   disappears, so the way back is offered. `t`, `p`, `d` and `x` show their change in the
   row; `Ctrl/Cmd+Z` still undoes them. Every undo shows a short toast saying what it took
   back, or why it couldn't. A toast stays 8 seconds, longer while the pointer or focus is on it.
3. **No limit on the history** (Mohamed): everything since the vault opened, as §5 says.
   Entries are small files, so the copies kept are small.
4. **The history lives in the main process**, in the open vault's service. One history
   serves every window (quick capture comes in M1.12), and it goes when the app closes or
   another vault opens, because the service does.
5. **What each undo does.** A trashed entry comes back from `.trash/` to its old path. A
   `t`/`p`/`d` change or an edit gets the file's earlier bytes back exactly. An `x` moves its
   `resolution` entry to the trash, never deletes it (CLAUDE.md hard rule 1), so the loop is
   open again. People added to people.yaml by an edit stay. New captures are not undone:
   they are not list actions, and `Del` removes one.
6. **An undo never overwrites.** It checks the file is exactly what the action left (its
   hash). If the file changed since (`VAULT_FILE_CHANGED`), is gone (`VAULT_FILE_NOT_FOUND`)
   or a file took its old place (`VAULT_FILE_EXISTS`), nothing is written, the toast says why,
   and the action leaves the history, so the next undo reaches the one before it. Any other
   failure (a file held open on Windows) keeps the action, to try again.
7. **Putting a file back is in `core`** (`restoreFromTrash`), and never replaces a file. Undo
   of a change uses `snapshotFile` and `writeBack`, which write the copy in one step only
   over the bytes the change saved.

New bridge calls: `entry.trash`, `entry.undo`. The vault format is unchanged.
