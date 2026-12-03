# ADR-0006: Answers to the spec's open questions

- Status: accepted (Mohamed, 2026-12-03)
- Date: 2026-12-03

## Context

`docs/SPEC.md` v0.1 ended with six open questions. Mohamed answered them before M0.3c.
This ADR records the answers so later work does not reopen them.

## Decision

1. **Quick-capture hotkey: `Ctrl+Alt+N`**, remappable through `shortcuts` in `ngz.yaml`.
   `Ctrl+N` alone was considered first; it was rejected because a global hotkey takes the
   key away from every other app, and `Ctrl+N` is "new window/document" almost everywhere.
2. **"This week" starts on Sunday** by default (Kuwait). `week_start` in `ngz.yaml` already
   makes it configurable; no format change.
3. **GitHub home: https://github.com/moh-sarwat/ngz.** No separate organisation for now.
4. **Wordmark:** the N rotated into a Z. Design work happens later, before M5.
5. **Import of existing notes (Markdown, CSV) is not in v1.** The `import` value of
   `source` stays in the format so a later importer needs no format change.
6. **Opt-in automatic Git commits of the vault as a backup: yes.** Off by default. It is
   placed in a milestone when M1 is broken down in plan mode. That plan must settle two
   things with Mohamed: whether it needs the user's own `git` installed or a library (a new
   dependency), and how it stays out of the ≤ 50 ms save path (commits run afterwards, in
   the background, like AI).

## Alternatives rejected

- **`Ctrl+N` as the global hotkey:** clashes with "new" in browsers, editors and file
  managers.
- **An `ngz-app` organisation:** not needed while there is one maintainer; the repo can be
  transferred later and GitHub redirects the old URL.
- **Import in v1:** adds scope before the core is proven; the format already allows it.

## Consequences

The M1 quick-capture task uses `Ctrl+Alt+N`, with `ngz capture` as the Wayland fallback
(SPEC §Risks). The M1 plan includes a Git-backup task or explicitly defers it.
