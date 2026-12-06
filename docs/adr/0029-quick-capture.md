# ADR-0029: Quick capture

- Status: accepted (Mohamed, 2026-12-06: questions answered at the start of M1.12)
- Date: 2026-12-06

## Context

The spec asks for a global key (`Ctrl+Alt+N`, remappable, ADR-0006) that opens a small input
from any app: `Enter` saves and closes, `Esc` cancels. There is also a tray icon, and
`ngz capture` opens the same window for a GNOME shortcut on Wayland. The spec does not say what
closing the main window does once the app lives in the tray, what you see after saving, or
whether NGZ starts at login. M1.12 is split into three PRs: the window and the key (M1.12a),
the tray (M1.12b), and `ngz capture` (M1.12c).

## Decision

1. **Closing the main window keeps NGZ running in the tray** (Mohamed), so the key still works.
   Quit is in the tray menu and on `Ctrl/Cmd+Q`. The first time, a note says NGZ is still
   running. (M1.12b. Until then, closing the main window quits as before.)
2. **After `Enter`, "Saved to #project" shows for about 0.6 s, then the window closes**
   (Mohamed). You can see where the line went without opening NGZ.
3. **"Start NGZ when I log in" is a setting, off by default** (Mohamed). Started that way,
   NGZ opens in the tray with no window. (M1.12b, in the tray menu, as there is no settings
   screen yet.)

## Smaller choices (M1.12a)

4. **The window is the capture input alone**, with the same suggestions after `#`, `!`, `@`, the
   chips, "Create project X?" (`Alt+Enter`) and `↑` to edit the newest entry. Today's entries
   are not shown. A line under the input shows `Save Enter · Cancel Esc`.
5. **When the result has something to read** (a token NGZ couldn't use, or a file it couldn't
   update), the window stays open, and the line under the input says `Close Esc`. "No type
   given, so it's saved as !note" and "Did you mean #…?" don't hold it open, as on the
   capture screen, where they aren't marked either.
6. **Clicking elsewhere hides the window and keeps the text**; the key brings it back as it
   was. A save or `Esc` starts the next one empty. Typing again during the 0.6 s keeps it open.
7. **It opens on the screen the pointer is on**, across the middle and a fifth of the way
   down, above other apps and out of the taskbar. Its height follows what it shows.
8. **With no vault open, the key shows the main window**, where the first run opens one.
9. **When another app or the system already holds the key**, the main window says so, with
   the key and where to change it. The remap must be one key with Ctrl, Alt, Cmd or Mod, since
   it is taken from every app: a plain letter or a two-key sequence is left out with a warning,
   as other unusable remaps are (ADR-0021).
10. **The window is made the first time the key is pressed and then kept, hidden**, so later
    presses open it at once. It shows the same page as the main window, at `#quick`, with the
    same locked-down settings (CLAUDE.md hard rule 6).

## Addendum: smaller choices (M1.12b)

11. **The tray icon is a placeholder until M5** (Mohamed): a white check mark on a teal
    rounded square, the UI's accent; on macOS a black template image the menu bar tints. It
    is drawn in code, so there is no image file to ship; the real icon replaces it with the
    installers.
12. **The note is a small dialog, shown once** (Mohamed): "NGZ is still running", with the
    quick-capture key, how to open the window again and how to quit, and two buttons, OK and
    Quit NGZ. A dialog shows on every system, including GNOME, which has no tray without an
    extension; a notification can be hidden by Focus Assist or Do Not Disturb, and a tray
    balloon exists only on Windows. `closeNoteShown` in the app's settings remembers it.
13. **The main process speaks through i18next too** (Mohamed): the tray menu and the note
    have their own small English and Arabic files in the desktop package, in the UI's
    language, and follow it when it changes. i18next is already an approved dependency.
14. **The menu:** Open NGZ, Quick capture (with its key shown), "Start NGZ when I log in" (a
    tick box), Quit NGZ. A click on the icon opens NGZ on Windows and Linux; on macOS it
    opens the menu, as usual there. Quick capture with no vault open shows the main window,
    as the key does.
15. **Quitting:** `Mod+Q` (`app.quit` in the shortcut registry and the palette), the tray menu
    and the note's Quit button. Closing the window lets it go (it is made again when opened),
    so a closed window uses no memory.
16. **Start at login is kept by the system, not in NGZ's settings**, so the tick box is
    never out of step with what happens: Electron's login items on Windows (with `--hidden`)
    and macOS (which says it started NGZ at login), and `~/.config/autostart/ngz.desktop` on
    Linux, read by GNOME, KDE and others. An AppImage is started by its own file
    (`APPIMAGE`). The item is left out of the menu on any other system.

## Alternatives rejected

- **Closing the main window quits:** quick capture would stop working without notice.
- **Close at once after saving:** fastest, but no sign of where the line went.
- **An OS notification after saving:** these pile up in the notification centre on Windows.
- **Clearing the text when the window loses focus:** a click elsewhere would lose a half-typed
  line.

## Consequences

The bridge gains `quick.close`, `quick.fit` and the `quick.shown` event, and `shortcuts.get`
says whether the quick-capture key is held. The main process keeps a reference to its main
window, because the hidden quick-capture window is also a window. End-to-end tests of the key
come with M1.14.
