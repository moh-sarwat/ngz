# ADR-0021: Shortcut keys and remaps

- Status: accepted (Mohamed, 2026-12-04, at the start of M1.5)
- Date: 2026-12-04

## Context

The spec says every action has a key, keys bind to physical positions so they work with an
Arabic layout, two-key sequences time out after 800 ms, and users remap keys under
`shortcuts:` in `ngz.yaml` (`{action-id: "Ctrl+Alt+N"}`). It does not say how a key is
written, what happens to a remap that cannot be used, or when a key may be used twice.

## Decision

1. **Keys are written as English key labels.** `Ctrl+Alt+N`, `Shift+Enter`, `?`, `Esc`,
   `Up`, `Del`, and `G P` for two keys pressed one after the other. `Mod` is Ctrl on Windows
   and Linux and Cmd on macOS; `Ctrl` and `Cmd` always mean those keys. Names ignore case.
   NGZ turns each label into the physical key (`KeyboardEvent.code`) that types it on an
   English (US) keyboard; `?` means Shift and the `/` key. At most two keys in a row.
2. **A remap that cannot be used is left out, with a warning.** It names no action, its keys
   cannot be read, or another action has the same keys: that action keeps its default and
   the app lists the remap and the reason. Every other remap still applies. (Problems,
   M1.11, will list them too.)
3. **When keys clash.** Two actions may not share keys, nor may one's key start the other's
   sequence (`G` and `G P`), if both can be live at once. Keys are live in one of two modes:
   **typing** (in an input) or **navigating**. Input keys are live while typing; screen and
   list keys while navigating; app-wide keys while navigating, and also while typing when
   they use Ctrl, Alt, Cmd or Mod. So Enter can save in the input and open an item in a
   list. Defaults never move: a remapped key that clashes is the one dropped. When two remaps
   clash, the one written later in the file is dropped. Two actions can swap keys.
4. **One registry in `contracts`** (`SHORTCUT_ACTIONS`) holds every action's id, default
   key and where it works; the UI, the cheat sheet, `docs/SHORTCUTS.md` and (from M1.12) the
   main process's quick-capture key all read it. A test keeps the defaults free of clashes.
5. **Defaults not set by the spec:** "save exactly as typed" is `Mod+Enter` (Cmd+Enter on
   a Mac, the usual key there; the spec wrote Ctrl+Enter), and "switch language" (promised
   by ADR-0020) is `Mod+Shift+L`.
6. Keys pressed while an input method is composing a character are ignored, and a
   half-typed sequence is forgotten when the window loses focus.

## Alternatives rejected

- **Raw position codes in `ngz.yaml`** (`Control+Alt+KeyN`, `KeyG KeyP`): no translation
  table, but hard to read and easy to get wrong.
- **Ignore every remap when one is bad:** simpler, but one typo would undo all of a user's
  remaps.
- **Keys by character (`KeyboardEvent.key`):** simple, but with an Arabic layout
  active the G key types `ل`, not `g`, so `g p` would stop working there.

## Consequences

`ngz.yaml`'s `shortcuts` values stay plain strings; the format does not change. The
notation is documented in `docs/VAULT_FORMAT.md`. Remaps are read when the vault opens and
again when `ngz.yaml` changes.
