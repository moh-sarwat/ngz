# ADR-0007: Flag, don't hide, files with cross-file problems

- Status: accepted (Mohamed, before M0.3c)
- Date: 2026-12-03

## Context

ADR-0004 moved checks that need more than one file to core: an entry's type is known, its
project file exists, its handles are in `people.yaml`, `owner`/`due` are allowed by its
type, a project's slug matches its file name, ids are unique. `docs/VAULT_FORMAT.md` §10
says such files are listed in Problems but not whether NGZ still uses them.

## Decision

1. **Two kinds of Problem.** A file that does not parse or breaks the format on its own
   (`FILE_MISSING`, `FRONTMATTER_MISSING`, `YAML_INVALID`, `SCHEMA_INVALID`,
   `VERSION_TOO_NEW`) is left out and never rewritten (hard rule 1). A file that parses but
   points at something missing (`TYPE_UNKNOWN`, `PROJECT_MISSING`, `PERSON_UNKNOWN`,
   `FIELD_NOT_ALLOWED`, `SLUG_MISMATCH`, `DUPLICATE_ID`) is **kept**: it shows in timelines
   and search and can be edited, which is how it gets fixed. `isUnusableFile()` in contracts
   tells them apart.
2. **No cascade.** If `types.yaml` or `people.yaml` is unusable, the checks that depend on it
   are skipped; only that file is listed, not every entry.
3. **Duplicate ids:** every file sharing the id is listed and kept; none is merged, renamed
   or trashed.
4. **Only entry and project files go to the trash** (`entries/**/*.md`, `projects/*.md`).
   The trashed copy is made first (hard link, or exclusive copy without hard links) and the
   original removed after. If the original can't be removed, the copy is taken back and the
   save fails with an error to retry, so the file is never in neither place.

## Alternatives rejected

- **Hide until fixed:** stricter, but one typo in a project name makes an entry vanish from
  every view, which feels like data loss.

## Consequences

The index (M0.4) and derived state (M0.5) must cope with flagged files, e.g. two entries
with one id. On file systems without hard links, an edit made by another app in the moment
between copying and removing the original would be lost with the original; on NTFS, APFS and
ext4 the hard link makes both names the same file, so this cannot happen.
