# ADR-0014: What `ngz ls` lists, how it sees hand edits, and what `ngz doctor` checks

- Status: accepted (Mohamed, 2026-12-03, before M0.7b)
- Date: 2026-12-03

## Context

M0.7b adds `ngz ls [--project] [--open]` and `ngz doctor` (ROADMAP M0.7). The SPEC names
them but leaves open what plain `ls` shows, how a command that reads the index learns about
files edited outside NGZ (by hand, by a sync tool, by `git pull`), and where `doctor` gets
the Problems and what it returns. The desktop app will watch the vault (chokidar, M1); a
CLI run has no watcher.

## Decision

1. **Plain `ngz ls` lists every entry, newest first**, the Inbox included, one line each:
   when, type, project (or `(inbox)`), the body's first line (shortened) and the due date.
   `--project <name>` takes a slug, name or alias, with or without `#`, matched as search
   matches names. `--open` lists open loops, oldest first. No limit.
2. **`ls` checks for changed files first.** The index keeps each entry, project and vault
   YAML file's modified time and size as it read them (`files` table, index schema 4).
   `VaultIndex.refresh()` compares them with the disk and re-reads only what was added,
   changed or removed; over 200 changes, or an empty index, it rebuilds. The result is the
   same as a full reindex.
3. **`ngz doctor` reads every file now** (`scanVault`), prints each Problem under its file,
   then brings the index up to date. It exits **1 when there are Problems**, 0 when clean,
   so a script can check a vault.

## Alternatives rejected

- **Plain `ls` shows the latest 20, or a projects overview:** easier to read on a big vault,
  but not chosen; a pager or `head` does the same job.
- **Trust the index:** fastest, but hand edits stay invisible until `ngz reindex`.
- **Full reindex before every `ls`:** always right, but up to ~15 s on 10,000 entries.
- **Compare content hashes:** catches every edit, but reads every file each time.
- **`doctor` from the index, or always exit 0:** instant but possibly stale; or no way for a
  script to tell a clean vault.

## Consequences

An edit that keeps both a file's size and its modified time (within the file system's
clock step) is not seen by `refresh()`; `ngz reindex` and `ngz doctor` always see it.
Measured on 10,000 entries: refresh with nothing changed ≈ 0.3 s, listing every entry
≈ 60 ms (`pnpm perf`). The index schema goes from 3 to 4, so existing indexes are rebuilt
once, automatically. No vault format change.
