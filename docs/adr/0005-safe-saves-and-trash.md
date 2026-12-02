# ADR-0005: Safe saves: refuse stale edits, write atomically, never overwrite the trash

- Status: accepted (Mohamed, before M0.3)
- Date: 2026-12-02

## Context

`docs/VAULT_FORMAT.md` says what NGZ writes, not how. Users keep the vault in sync tools
and edit it in other apps (Obsidian, a text editor), so a file can change between NGZ
reading it and NGZ saving it. A crash during a save, or a name clash in `.trash/`, must not
cost data (hard rule 1).

## Decision

1. **A save refuses if the file changed on disk since NGZ read it.** Every read records a
   hash of the file's bytes; a save compares it with the file as it is now. If they differ
   the save fails with `NgzError` code `VAULT_FILE_CHANGED`, nothing is written, and the
   caller reloads the file. The other edit is never overwritten.
2. **Saves are atomic.** NGZ writes the new content to a temporary file in `.ngz/tmp/`, then
   renames it over the target in one step. A crash leaves either the old file or the new
   one, never half of each. Sync tools never see the temporary files, because `.ngz/` is
   excluded from sync.
3. **Trash never overwrites.** A file is moved to `.trash/` at the same relative path. If
   that path is taken, the new arrival gets `~2`, `~3`, … before its extension
   (`a.md` → `a~2.md`), so every trashed copy is kept.
4. **An entry's file name uses the clock time written in `occurred`**, in the offset written
   there, so the name matches what the file says on any machine.

## Alternatives rejected

- **Last save wins**: simpler, but silently loses an edit made in another app.
- **Write in place**: simpler, but a crash or power cut mid-save can leave a broken file.
- **Replace the older trashed copy**: deletes data.
- **File name from the machine's current time zone**: the same entry would get a different
  name on another machine.

## Consequences

Reads return a content hash that callers keep until they save. On some systems a rename
fails while another program holds the target open; that save fails with an error to retry,
and is never half done.

## Note (M0.3b, approved by Mohamed 2026-12-03)

A new file is put in place with a hard link, which fails if the name is taken. Some file
systems have no hard links (FAT, exFAT, some network drives); there NGZ copies the temp file
with an exclusive copy instead. It still never replaces a file, but a crash mid-copy can leave
that one new file incomplete. Existing files are never at risk: edits always use a rename.
