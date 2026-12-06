# ADR-0025: The project screen

- Status: accepted (Mohamed, 2026-12-05: questions answered at the start of M1.9 and of M1.9c)
- Date: 2026-12-05

## Context

M1.9 adds the project screen (SPEC, "UX & keyboard"): `g p` opens a picker, and the screen
shows a status card (status, note, date set; open loops by type; the last 5 decisions; next
actions with due dates), then the project's timeline. `s` sets the status with a `status`
entry, and projects can be added and renamed. The spec doesn't say how the picker works, how
much of the open loops the card lists, what `s` asks for, or whether the app may change a
slug. M1.9 is split into three PRs: the screen (M1.9a), setting the status (M1.9b), and adding
and renaming projects (M1.9c).

## Decision

1. **`g p` opens a filter list** (Mohamed). A box over the page lists the projects not
   archived, the one with the newest logged entry first, then those with no entries by name.
   Each shows its status. Typing filters by name, slug or alias, ignoring case and
   diacritics, as `p` does. The arrows move, `Enter` opens the project, `Esc` closes the box.
2. **The card counts open loops and lists the ones to act on** (Mohamed). Under the status
   line:
   - one line counts the open loops by type ("2 blockers · 1 risk · 4 actions");
   - **Next actions**: the open loops whose type has a due date (`action` and `waiting` out of
     the box), soonest due first, overdue ones marked, those with no due date last;
   - **Last decisions**: the five newest `decision` entries by when they happened.
   Then the **timeline**: every entry of the project, newest first, under a heading per day.
3. **`s` asks for the status, then an optional note** (Mohamed), like `x`. Left empty, the
   note is "Status: at risk" in the app's language. The card shows the note. (M1.9b.)
4. **The app changes a project's name and slug** (Mohamed). One box holds both. A new name
   only edits the project file. A new slug runs the same rename as `ngz project rename`
   (ADR-0015), after the user confirms it; it is not in `Ctrl/Cmd+Z`'s history. (M1.9c.)

## Smaller choices (M1.9a)

5. **The card and the timeline are one list.** Next actions, decisions and the days are
   groups of the shared list (ADR-0024 §2), so `j`/`k` go through all of them and every list
   key works on every row. An entry can be in two groups (a decision is in the timeline too),
   so a list row is now known by its group and its path, not by its path alone.
6. **The status line** shows the status, the note (the `status` entry's text) and the date
   it was set (when that entry happened). A project with no `status` entry says so. The AI
   suggestion the spec mentions comes with AI, in M2/M3.
7. **`e` on the project screen** goes to the capture screen with the entry open in the input,
   as `e` does under it. `g c` goes back to the capture screen without one.
8. **Where you are is kept while the app runs.** `g c` and `g p` switch screens; the project
   screen remembers its project until another is picked. A project whose file goes away (it
   was renamed or trashed elsewhere) shows a line saying so, and `g p` picks another.
   Archived projects are not in the picker; the palette (M1.11) will reach them. A bar at
   the top shows the way to each screen, with its keys, and works with a click too (added
   after Mohamed tried the screen and found no visible way back). The timeline joins it in
   M1.10.
9. **Read again on every change**, as today's list is: `vault.changed` reloads the picker and
   the screen.

New bridge calls: `project.list`, `project.view`. The vault format is unchanged.

## Smaller choices (M1.9b)

10. **`s` opens a box under the status line**, like the boxes under list entries. It lists
    the five statuses, starting on the one set now; `1`–`5` (by physical key, so they work
    on an Arabic layout) or the arrows and `Enter` pick one. Then the note box: `Enter`
    saves, `Esc` closes without saving. Focus goes back to where it was.
11. **A "Set status" button with its key** sits beside the status line, so the action is
    visible and works with a click too.
12. **`Ctrl/Cmd+Z` takes back an `s`**, as it does an `x`: the new `status` entry goes to
    `.trash/` (never deleted), so the status before it shows again.

New bridge call: `project.setStatus`. The vault format is unchanged: a `status` entry was
already part of it.

## Smaller choices (M1.9c)

Mohamed, 2026-12-05, at the start of M1.9c.

13. **`Alt+Enter` in the picker adds a project**, the same action (`entry.createProject`)
    that creates one from an unknown `#name` on the capture screen, so one remap moves both.
    A "New project" button with its key sits in the picker too. The box becomes the
    new-project form: the name is what was typed, the short name filled in from it as on the
    first-run screen (never from Arabic). `Enter` adds the project and opens it; `Esc` goes
    back to the list.
14. **`r` renames**, with a "Rename" button beside the name. The box holds the name and the
    short name only; aliases stay with the CLI for now (a slug rename keeps the old slug as
    an alias by itself). When renaming, the short name does not follow the name.
15. **A new short name asks first.** After `Enter`, the box says how many entries will be
    rewritten (the project's timeline holds every entry of the project), shows
    `#old → #new`, and says that a list of the changed files is kept and the old short name
    still works. `Enter` renames; `Esc` goes back to the fields with what was typed. If the
    rename fails (the slug is taken, or an entry file does not parse), the box goes back to
    the fields and says why; nothing was changed. After a rename the screen shows the
    project under its new short name.

New bridge call: `project.rename`. The vault format is unchanged: the rename is ADR-0015's.

## Alternatives rejected

- **`g p` returning to the last project, the picker on a second press:** two different
  meanings for one key.
- **A full-page project list:** slower to reach a project, and the palette will list them.
- **Every open loop listed on the card:** a busy project's card pushes the timeline far down.
- **Counts only:** the loops to act on would be lost in the timeline.
- **A required note on `s`:** slows down a frequent action; **no note:** the card can't say why.
- **Name only in the app, slugs left to the CLI:** a rename is a normal thing to want, and
  the CLI already does it safely.
- **Undo for slug renames:** a second rewrite of many files, for an action that is confirmed
  first and can be renamed back.
- **Separate lists for the card and the timeline:** `j`/`k` could not move from one to the next.
