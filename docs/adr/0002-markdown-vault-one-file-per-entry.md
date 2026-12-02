# ADR-0002: Markdown vault, one file per entry, derived state

- Status: accepted
- Date: 2026-12-02

## Context

Users must own their data, read it without NGZ, and sync it with tools they already use
(Git, Syncthing, iCloud, OneDrive). Entries are mostly appended, rarely edited.

## Decision

- Source of truth: Markdown files with YAML frontmatter, one file per entry, stored in
  `entries/YYYY/MM/` (not per project). SQLite in `.ngz/` is a disposable index.
- Entry files are never renamed; moving an entry between projects edits one field.
- Open/resolved and project status are derived from entries (`resolves`, `status`
  entries), never stored twice.

## Alternatives rejected

- **One file per project**: easier to read, but two devices appending to one file conflict.
- **Database only**: faster, but not human-readable, not Obsidian- or Git-friendly.
- **Status fields on the original entry/project**: creates two sources of truth and
  turns appends into edits, which sync tools handle worse.

## Consequences

Many small files (≈5,000 a year at 20 entries a day) — fine for file systems and the index.
Format changes need migrations; see `docs/VAULT_FORMAT.md`.
