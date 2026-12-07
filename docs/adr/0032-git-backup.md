# ADR-0032: Git backup

- Status: accepted (Mohamed, 2026-12-06: asked at the start of M1.13)
- Date: 2026-12-06

## Context

ADR-0017 put an opt-in Git backup in M1 (task M1.13): it uses the `git` already installed,
is off by default, commits in the background after saves, never sits in the ≤ 50 ms save
path, and shows a failed commit while saving goes on. It left open where the switch lives,
what happens in a folder that is not yet a repository, whether commits are pushed, and how
long NGZ waits before committing.

## Decision

1. **The switch is in the tray menu and the palette** (Mohamed). The tray gets a "Back up
   with Git" checkbox beside "Start NGZ when I log in" (M1.13a). The palette gets a command
   with its own key, and the top bar shows a warning only while commits are failing, as it
   does for Problems (M1.13b). There is no Settings screen.
2. **Turning it on sets the repository up** (Mohamed). In a folder that is not a repository,
   NGZ runs `git init`. In every case it makes sure `.gitignore` leaves out `.ngz/` (the
   rebuildable index), adding that one line, at the end, when it is missing; nothing else in
   the file is changed. A vault **inside another repository** (a folder of a larger repo) is
   refused with `GIT_NESTED_REPO`: committing there would sweep in files that are not the
   vault's. Then it commits whatever is there, so the backup starts complete.
3. **Local commits only; nothing is pushed** (Mohamed). Hard rule 5 stays as it is. The
   backup guards against mistakes and bad edits, not a lost computer; an off-machine copy
   comes from a synced folder or a push by hand.
4. **A commit runs one minute after the last change** (Mohamed). Every change the watcher
   sees counts, from NGZ or another program, so saves close together become one commit.
   Quitting NGZ commits what is waiting first, for at most five seconds.
5. **Each commit takes everything in the vault** (`git add -A`, then `git commit`), with the
   message `NGZ backup: N files changed`. If `git` has no `user.email` set, the commit is
   made as `NGZ <ngz@localhost>`; a name and email the user set are always used. NGZ never
   runs a Git command that changes files in the working folder (no checkout, reset, stash or
   pull), so Git backup cannot lose vault data.
6. **The setting is kept per vault, on this computer**: `gitBackup` in the app's settings
   (ADR-0020) lists the vault folders with backup on. Opening one of them turns backup on
   again, which sets the repository up again if it was removed. The vault format does not
   change.
7. **When `git` is missing**, turning it on fails with `GIT_NOT_FOUND` and the setting stays
   off. A commit that fails (`GIT_FAILED`: a lock held by another Git, a hook that refused,
   `git` gone) is shown with Git's own words and tried again a minute later; saving is never
   held up by it.

## Alternatives rejected

- **A Settings screen:** clearer, but a bigger task, and NGZ has no other setting for it yet.
- **Asking before `git init`:** one more dialog for a choice the user already made by turning
  backup on.
- **Refusing a folder that is not a repository:** asks the user to learn Git first.
- **Pushing when a remote is set:** an off-machine copy, but network use that hard rule 5
  does not allow, and credentials prompts NGZ cannot answer in the background.
- **A commit five seconds after each save:** finer history, but many tiny commits.
- **A commit every ten minutes:** fewer commits, but more work outside the backup.
- **Keeping the switch in `ngz.yaml`:** the vault would carry it to other computers, where
  `git` may be missing, and the format would change.

## Consequences

M1.13 is split in two: M1.13a (the backup in the main process, its setting, the API calls
`backup.status` and `backup.set`, the `backup.changed` event and the tray checkbox) and
M1.13b (the palette command and its key, and the top-bar warning). Tests run real `git` in
temp folders and skip where `git` is missing. Three error codes are added: `GIT_NOT_FOUND`,
`GIT_NESTED_REPO` and `GIT_FAILED`.

## Addendum: in the app (M1.13b)

8. **The key is `Mod+Shift+B`** (Mohamed): Ctrl+Shift+B, or Cmd+Shift+B on macOS. It needs
   modifiers, so it can't fire by accident while typing, and it works from the capture input.
   The palette lists it as "Turn Git backup on or off". It can be remapped in `ngz.yaml` as
   `backup.toggle`. A sequence like `G B` was rejected: `G` keys go to screens.
9. **The key switches at once, then says so** (Mohamed). There is no question before turning
   off, because turning off keeps the Git history and is undone by pressing the key again. A
   line under the top bar says "Git backup is on" or "off" for a few seconds. When backup
   can't turn on, the line gives the reason, Git's own words for `GIT_FAILED`, and the code.
   It stays until the key is pressed again or backup turns on from the tray.
10. **The failing warning** sits under the top bar while a commit is failing. It shows Git's
    words and the code, says that entries are still saved and that NGZ retries every minute,
    and shows the key to turn backup off. It goes away at the next commit that works.
