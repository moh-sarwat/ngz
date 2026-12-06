# ADR-0026: The timeline

- Status: accepted (Mohamed, 2026-12-06: questions answered at the start of M1.10)
- Date: 2026-12-06

## Context

M1.10 adds the timeline (SPEC, "UX & keyboard"): `g t` shows all entries by day, filtered by
project, type or person, with a switch between "when it happened" and "when logged". The spec
doesn't say how the filters are chosen, which key switches the order, or how much history is
shown. M1.10 is split into two PRs: the screen and the switch (M1.10a), then the filters
(M1.10b).

## Decision

1. **Filters are typed as tokens** (Mohamed). `f` opens a filter box where you type the same
   tokens as on the capture screen: `#atlas !decision @sara`, with the same suggestions after
   `#`, `!` and `@`. Several of one kind mean any of them; different kinds must all match.
   (M1.10b.)
2. **`w` switches the order** (Mohamed): "when" it happened or was logged. Two buttons beside
   the title show both orders, the one shown pressed, with the key after them; a click works
   too.
3. **Everything is loaded** (Mohamed). The list draws only the rows near the screen
   (ADR-0024 §1), so thousands of entries stay fast; there is no "show older" step.

## Smaller choices (M1.10a)

4. **The timeline uses the shared list**, so `j`/`k`/`Enter`/`e`/`x`/`t`/`p`/`d`/`Del` work on
   its rows, and `e` opens the entry in the capture input, as on the project screen.
5. **Each row shows its `#project`**, since the timeline mixes projects; Inbox entries show
   none.
6. **A day is the date written in the entry**, as on the project screen: `occurred` when
   ordered by when it happened, `created` when ordered by when logged. A row's time is the
   one that orders it. Both are in the entry's details (`Enter`).
7. **By when logged**, entries are ordered by the moment they were logged (not the text, so
   different time zones compare right), then the later id, then the path, like today's list.
8. **The order is kept while the app runs**, as the project screen keeps its project
   (ADR-0025 §8), and the top bar gets a "Timeline" button with its keys.
9. **`w` works "on the timeline"**, a new group on the cheat sheet and in docs/SHORTCUTS.md.

New bridge call: `timeline.view`, every entry newest happened first; the screen re-orders by
when logged itself. The vault format is unchanged.

## Alternatives rejected

- **Three pickers (`f p`, `f t`, `f @`) or a row of chip buttons:** more keys to learn, and
  the token grammar already says the same thing.
- **`l` for the switch:** names one side of it. **Tabs:** `Tab` accepts chips in the input.
- **The last 90 days, then "show older":** an extra step for little gain, as the list is
  virtual.
- **Ordering by when logged in the service:** a second call for the same entries; the screen
  already has them all.

## Addendum: the filters (M1.10b)

Questions answered by Mohamed on 2026-12-06, at the start of M1.10b.

10. **The list follows as you type** (Mohamed). Each token that names something applies at
    once; `Enter` or `Esc` leaves the box for the list and keeps the filter. While a `#`,
    `!` or `@` token is typed, the capture input's suggestions show with its keys, so `Enter`
    and `Tab` choose one first. The `!status at-risk` choices are left out: a filter sets
    nothing.
11. **What can't be used is left out and named** (Mohamed). `#nosuch` gets "isn't a project,
    so it's left out", and plain words get one note pointing to search (`/`, M1.11). The
    token being typed is not noted, so a half-typed `#atl` never empties the list or flags
    itself.
12. **The filter is kept while the app runs** (Mohamed), as the order is (§8); another vault
    clears it.

Smaller choices:

13. **The box is always shown** above the days, with its key `F`, so the filter in force is
    visible. `Shift+F` and a Clear button clear it. A count ("Showing 12 of 340") appears
    while it leaves entries out.
14. **A token is known by** a slug, handle or type key, or a name, alias or type letter,
    ignoring case and diacritics, as the suggestions match. Besides the vocabulary, the
    filter knows what the entries themselves use: an archived project, the `status` and
    `resolution` types, a person not in people.yaml.
15. **`@person` matches an entry's people or its owner.**

Filtering happens in the screen, over the entries `timeline.view` already gave; no new
bridge call. The vault format is unchanged.