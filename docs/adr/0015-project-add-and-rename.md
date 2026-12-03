# ADR-0015: How `ngz project add` is typed, and how a rename keeps the vault whole

- Status: accepted (Mohamed, 2026-12-03, before M0.7c)
- Date: 2026-12-03

## Context

M0.7c adds `ngz project add` and `ngz project rename` (ROADMAP M0.7). VAULT_FORMAT §4 says a
rename "rewrites the project file name and the `project` key of every entry, after writing
a backup list to `.ngz/`". It leaves open how a project is typed on the command line, what
happens to the old slug, what to do with an entry file that does not parse (hard rule 1:
never rewrite one), and how a rename that stops part way (crash, a file held open) is finished.

## Decision

1. **`ngz project add <slug> ['<name>'] [--alias <a>]…`.** The slug comes first and is
   checked against the slug rule; the name is optional and defaults to the slug; `--alias`
   may be repeated, in any script. A slug is never derived from a name (an Arabic name has
   no automatic slug). If the new slug, name or an alias already names another project, the
   project is still added and the CLI says so.
2. **The old slug becomes an alias** of the renamed project (unless it is one already), so
   `#atlas` typed out of habit, and `ngz ls --project atlas`, still find it. The user can
   remove it by editing the project file.
3. **An entry file that may name the project but does not parse stops the rename** before
   anything is written. "May name" means its text has a line like `project: atlas`. The CLI
   lists those files; the user fixes them (`ngz doctor`) and runs the rename again.
4. **Order of steps, so running it again finishes it:**
   1. Copy `projects/<old>.md` to `projects/<new>.md` with the new slug and alias, keeping
      key order, unknown keys, comments and body. If the new file already holds exactly that
      text, it is left as it is; anything else there stops the rename.
   2. Write the backup list `.ngz/renames/<UTC time>_<old>_<new>.json`: the old project file
      and every entry file that named the old slug.
   3. Set `project` in each of those entries (ADR-0005 safe saves). A file that changed since
      it was read is skipped and reported; the old project file is then kept.
   4. Move `projects/<old>.md` to `.trash/` (never deleted).

   After a stop at any step, the vault still reads (at worst, entries named after a project
   whose file is in the next step), and `ngz project rename <old> <new>` again does the rest.
5. A rename changes the slug only; the display `name` is edited in the project file.

## Alternatives rejected

- **Name first, slug derived from it:** shorter for English names, but an Arabic name needs
  a slug typed anyway, so there would be two ways to type the same command.
- **Drop the old slug:** cleaner, but every old habit and script with `#atlas` breaks.
- **Rename what parses and skip broken files:** finishes, but leaves those files pointing at
  a project that no longer exists.
- **Rewrite entries first, project file last:** also finishes on a second run, but a stop
  between leaves entries that name a project with no file, flagged in Problems until rerun.

## Consequences

`@ngz/core` gains `renameProject` and `copyProjectAs`. A rename of a project with N entries
writes N + 2 files and moves one; on 10,000 entries that is seconds, not milliseconds, and
the index is then refreshed (rebuilt over 200 changes, ADR-0014). `.ngz/renames/` is local
and disposable like the rest of `.ngz/`; it is a record, and no command reads it. No vault
format change, no new dependency, no new error code.
