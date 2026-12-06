# ADR-0030: The vault watcher checks it is watching before it starts

- Status: accepted (Mohamed, 2026-12-06)
- Date: 2026-12-06

## Context

The vault watcher (chokidar v4, M1.3) reports files changed by other programs. On macOS it
says it is ready a moment before the system sends it anything, so a file changed in that
moment is missed until NGZ next reindexes. In CI this failed a different macOS test each time
(on `main`, on PR #48 and on PR #49), and five earlier commits patched single tests around it.

## Decision

After chokidar's `ready`, the watcher writes a small probe file, `.ngz/watch-probe`, every
100 ms until it sees it, then removes it, and only then says it is watching. The probe is
never reported. After 3 s it stops waiting and starts anyway, so opening a vault never hangs;
a probe that can't be written (a read-only vault) is reported through `onError`.

`.ngz/` is NGZ's own disposable folder (VAULT_FORMAT §9), so nothing in the vault format
changes. `.ngz/` itself is now watched, for the probe only; everything else in it stays
ignored.

## Alternatives rejected

- **Fix only the tests** (a shared "write until seen" helper): the app would keep the gap.
- **Leave it and re-run CI:** costs time on most PRs, and hides real failures among flaky ones.
- **A probe in the vault's root:** a sync tool or editor would see NGZ's file there.

## Consequences

Opening a vault takes a few milliseconds longer on macOS and about one file write elsewhere;
saving is not affected. The earlier per-test workarounds stay; they are harmless.
