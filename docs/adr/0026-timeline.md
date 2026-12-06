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
