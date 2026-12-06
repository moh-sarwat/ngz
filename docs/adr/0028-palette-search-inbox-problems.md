# ADR-0028: Search, Inbox, Problems and the palette

- Status: accepted (Mohamed, 2026-12-06: questions answered at the start of M1.11)
- Date: 2026-12-06

## Context

M1.11 adds four things the spec names but doesn't shape: search (`/`, "with Arabic
matching"), the Inbox (entries with no project, SPEC "AI pipeline"), Problems (the files NGZ
could not read, VAULT_FORMAT §10, what `ngz doctor` prints) and the command palette
(`Ctrl/Cmd+K`, "every command and every project"). The index already searches with Arabic
folding (ADR-0008), and `core` already lists the Inbox and the Problems. M1.11 is split into
three PRs: search (M1.11a), Inbox and Problems (M1.11b), then the palette (M1.11c), last so it
can list every command, the new screens included.

## Decision

1. **Search is its own screen** (Mohamed). `/` opens it with the cursor in a box; matching
   entries show below by the day they happened, newest first, in the shared list (ADR-0024),
   so `j`/`k`/`e`/`x`/`t`/`p`/`d`/`Del` work on them. Results follow as you type.
2. **The Inbox is a screen at `g i`, with a count in the top bar** (Mohamed). The count
   shows only while something is waiting; `p` on a row gives the entry a project. (M1.11b.)
3. **Problems is a screen at `g x`, with a warning in the top bar** (Mohamed), shown only
   when there are problems. Each row has the file's path, the reason, and "Show in folder",
   so the file can be fixed by hand. NGZ never rewrites it (hard rule 1). (M1.11b.)
4. **The palette lists commands and projects, then "Search entries for …"** (Mohamed):
   when what is typed matches no command or project, the last row opens search with that
   text. Entries themselves are not listed in the palette. (M1.11c.)

## Smaller choices (M1.11a)

5. **A word matches the start of a word**, and every word must match, as the index already
   does (`ngz` and the capture shortlist use the same). Arabic is folded as in ADR-0008:
   with or without ال, diacritics, tatweel or alef forms.
6. **Ordered by when it happened, not by best match**, so results read like the timeline
   and a day heading means one thing everywhere. Each row shows its `#project`.
7. **At most the newest 1000 are shown**, with "Showing the newest 1000 of N" when there
   are more; the list draws only the rows near the screen, so this is about the bridge.
8. **Entry files that could not be parsed but match** are counted in one line under the box
   ("Files NGZ couldn't read also match: 2"), not listed: they have no type or date to show.
   They are on the Problems screen (M1.11b).
9. **The text is kept while the app runs**, as the timeline's filter is (ADR-0026 §12);
   another vault clears it. On the search screen `/` puts the cursor back in the box, the
   text selected. `Enter` or `Esc` leaves the box for the list.
10. **A "Search" button in the top bar**, with its key, as the other screens have.

New bridge call: `search.run`. The vault format is unchanged.

## Addendum: smaller choices (M1.11b)

Asked at the start of M1.11b; Mohamed took each recommendation (2026-12-06).

11. **`o` shows a Problem's file in its folder**, on the row the keys act on (`j`/`k` move,
    as in a list); each row also has a "Show in folder" button. A file that is missing (a
    required `types.yaml`) shows the vault's folder instead. Only a path on the Problems
    list can be shown, so the window can't ask the main process to open any other file.
12. **Each reason is a plain sentence per Problem code, in English and Arabic, then the
    parser's own words** in small left-to-right text, as `ngz doctor` prints them, so the
    line number is there to fix the file by hand. The row also says whether NGZ left the
    file out until it is fixed, or still uses it and only flags it (ADR-0007).
13. **The top bar always has an Inbox button**, with "N waiting" beside it only while
    entries wait. **The Problems button shows only while there are problems**, in the
    warning colour, with the count; it stays while the Problems screen is shown, so the bar
    says where you are. `g i` and `g x` work either way.
14. **The Inbox is ordered as the timeline is**, by the day each entry happened, newest
    first, in the shared list, with a line naming `p` as the key that gives a project.

New bridge calls: `vault.counts`, `inbox.view`, `problems.list`, `problems.reveal`. New keys:
`g i` (`go.inbox`), `g x` (`go.problems`), `o` (`problems.reveal`). The vault format is
unchanged.

## Addendum: smaller choices (M1.11c)

Asked at the start of M1.11c; Mohamed took each recommendation (2026-12-06).

15. **The palette lists the commands that work anywhere and the shown screen's own**: go to
    capture, a project, the timeline, search, the Inbox, Problems; the input; undo; the
    language; the shortcuts sheet; and on a project "Set status" and "Rename", on the
    timeline the order and the filter. Row actions (`x`, `t`, `p`, `d`, `Del`, `o`) are left
    out: they act on the row the keys are on, which the palette hides. A command is listed
    only while something shown handles it, and runs as its keys would. "New project" is
    there too, with its keys (`g p` then `Alt+Enter`); it opens the picker on its form.
16. **Commands first, then projects**, each under a heading: commands in cheat-sheet order,
    projects as `g p` orders them, archived ones last and marked "Archived" (ADR-0025 §1).
    Typing filters both, ignoring case and diacritics, as the picker does.
17. **"Search entries for …" is always the last row once something is typed**, not only
    when nothing else matches as §4 said, so a word that names a project can still be
    searched for. It opens the search screen with the text.
18. **Built as the `g p` picker is, not with cmdk**: no new dependency, the same look and
    Arabic folding, and `Enter`/`Esc` through the shortcut registry. `Ctrl/Cmd+K` opens it
    from anywhere, even while typing, and closes it again. However it closes (`Esc`,
    `Ctrl/Cmd+K`, or a command that doesn't move the cursor itself, like undo), the cursor
    goes back where it was. The top bar has a "Commands" button with its keys. If the
    projects can't be listed, the palette says so, with the error code, and still offers the
    commands.
19. **The palette doesn't open over another box** (from the review of M1.11c): while an
    entry's box (`x`/`t`/`p`/`d`), the status box (`s`) or a project form (new or rename) is
    open, `Ctrl/Cmd+K` waits until `Esc` or saving closes it, so nothing typed there is lost
    and two boxes never stack. Over the `g p` picker's list it opens, closing the list.

`project.list` takes `includeArchived` (archived projects follow, marked `archived`). No new
keys. The vault format is unchanged.

## Alternatives rejected

- **An overlay with the top 10 hits:** quicker to dismiss, but no list keys on results, and
  the palette (§4) already covers the jump-to-something case.
- **Best match first:** the order of a long list of short notes by bm25 is hard to read, and
  breaks the day headings.
- **Inbox as a section on the capture screen:** older Inbox entries would crowd the screen
  meant for today.
- **Problems in the palette only:** a broken file could go unnoticed for weeks.
- **Entries in the palette:** a long, mixed list; search does this better.
