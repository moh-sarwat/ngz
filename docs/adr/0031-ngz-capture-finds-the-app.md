# ADR-0031: `ngz capture` finds NGZ through a note the app leaves

- Status: accepted (Mohamed, 2026-12-06: asked at the start of M1.12c)
- Date: 2026-12-06

## Context

`ngz capture` opens the quick-capture window, starting NGZ if it isn't running (ADR-0029,
M1.12c). It is meant for a GNOME keyboard shortcut on Wayland, where an app can't hold a
global key. To start NGZ, the command must know where NGZ is. There are no installers until
M5, so there is no fixed place to look. In development NGZ is Electron plus the app's folder.

## Decision

1. **Each time NGZ starts, it leaves a note** (Mohamed): `launch.json` in its settings folder
   (Electron's `userData`: `%APPDATA%\NGZ`, `~/Library/Application Support/NGZ`,
   `~/.config/NGZ`), holding the program and what it needs before any flag. It is the same
   command the login item uses, so an AppImage notes its own file (`APPIMAGE`), not the folder
   it unpacks to. The note is replaced whole each time. Writing it failing is logged; NGZ
   works on without it.
2. **`ngz capture` starts what the note names with `--capture`**, apart from itself, and exits
   once it has started. `NGZ_APP` points at another program and wins over the note.
   `NGZ_USER_DATA_DIR` moves the settings folder for the command as it does for the app.
3. **A running NGZ takes the request.** The new launch hands over through Electron's
   single-instance lock and closes. `--capture` is passed both on the command line and in the
   lock's `additionalData`, since Electron warns that Chromium may change the command line it
   passes on.
4. **Started with `--capture`, NGZ opens no main window**: it waits for the vault it opens at
   start, then shows quick capture. With no vault, it shows the main window, as the key does
   (ADR-0029 #8).
5. **The command takes no arguments and no `--vault`**: NGZ saves to the vault it has open.
6. **When it can't start NGZ, it says why**, with two new error codes: `APP_NOT_FOUND` (NGZ
   has never been opened here, or the note isn't one NGZ wrote) and `APP_START_FAILED` (the
   program has moved or can't be run). Both say to open NGZ once, or set `NGZ_APP`.

## Alternatives rejected

- **Only `NGZ_APP`:** the least code, but it needs setting by hand and breaks when NGZ moves.
- **An `ngz://capture` link registered with the system:** tidy once installed, but on Linux
  only an installer registers links, so it would not work before M5.

## Consequences

The CLI's `Io` gains `platform`, `home` and `launch`, so tests start no real program. The
note is not part of the vault format. Started from the note in development, NGZ shows the UI
last built to `out/`, not the dev server's. End-to-end tests of quick capture come with M1.14.
