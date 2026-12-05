// Turns key presses into actions from the shortcut registry (ADR-0021). Keys are compared by
// physical position (`KeyboardEvent.code`), never by the character typed, so `g p` works with
// an Arabic layout active. Time comes in with each press, so tests need no timers.
import {
  type KeyChord,
  type ShortcutBinding,
  type ShortcutId,
  shortcutModes,
} from "@ngz/contracts";

/** The parts of a KeyboardEvent the matcher reads. */
export interface KeyPress {
  readonly code: string;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly metaKey: boolean;
}

/** Typing in an input, or moving around lists and screens (docs/SPEC.md "Keyboard model"). */
export type ShortcutMode = "typing" | "navigating";

export type MatchResult =
  | { readonly kind: "action"; readonly id: ShortcutId }
  /** The first key of a two-key sequence; the next key decides. */
  | { readonly kind: "pending" }
  | { readonly kind: "none" };

/** Two-key sequences time out after this long (docs/SPEC.md). */
export const SEQUENCE_TIMEOUT_MS = 800;

/** Pressing one of these alone is never a shortcut; it is waiting for the key that follows. */
const MODIFIER_CODES = new Set([
  "ShiftLeft",
  "ShiftRight",
  "ControlLeft",
  "ControlRight",
  "AltLeft",
  "AltRight",
  "MetaLeft",
  "MetaRight",
  "OSLeft",
  "OSRight",
  "CapsLock",
]);

/** Whether a press is this chord. `Mod` is Cmd on macOS and Ctrl elsewhere. */
export function pressMatches(chord: KeyChord, press: KeyPress, mac: boolean): boolean {
  const ctrl = chord.ctrl || (chord.mod && !mac);
  const meta = chord.meta || (chord.mod && mac);
  return (
    press.code === chord.code &&
    press.ctrlKey === ctrl &&
    press.metaKey === meta &&
    press.altKey === chord.alt &&
    press.shiftKey === chord.shift
  );
}

export interface ShortcutMatcher {
  /**
   * Reads one key press at time `now` (ms). `enabled` says which actions the screen handles
   * right now; keys for other actions pass through untouched.
   */
  press(
    press: KeyPress,
    mode: ShortcutMode,
    enabled: (id: ShortcutId) => boolean,
    now: number,
  ): MatchResult;
  /** Forgets a half-typed sequence, e.g. when the window loses focus. */
  reset(): void;
}

export function createShortcutMatcher(
  bindings: readonly ShortcutBinding[],
  options: { readonly mac: boolean; readonly timeoutMs?: number },
): ShortcutMatcher {
  const timeout = options.timeoutMs ?? SEQUENCE_TIMEOUT_MS;
  let pending: { press: KeyPress; at: number } | undefined;

  const live = (mode: ShortcutMode, enabled: (id: ShortcutId) => boolean) =>
    bindings.filter((b) => shortcutModes(b.where, b.sequence, b.id)[mode] && enabled(b.id));

  return {
    press(press, mode, enabled, now) {
      if (MODIFIER_CODES.has(press.code)) return { kind: "none" };
      const candidates = live(mode, enabled);
      const first = pending;
      pending = undefined;
      if (first !== undefined && now - first.at <= timeout) {
        const done = candidates.find((b) => {
          const [a, z] = b.sequence;
          return (
            b.sequence.length === 2 &&
            a !== undefined &&
            z !== undefined &&
            pressMatches(a, first.press, options.mac) &&
            pressMatches(z, press, options.mac)
          );
        });
        if (done !== undefined) return { kind: "action", id: done.id };
        // Not a sequence: this key counts on its own.
      }
      const single = candidates.find((b) => {
        const [a] = b.sequence;
        return b.sequence.length === 1 && a !== undefined && pressMatches(a, press, options.mac);
      });
      if (single !== undefined) return { kind: "action", id: single.id };
      const starts = candidates.some((b) => {
        const [a] = b.sequence;
        return b.sequence.length === 2 && a !== undefined && pressMatches(a, press, options.mac);
      });
      if (starts) {
        pending = { press, at: now };
        return { kind: "pending" };
      }
      return { kind: "none" };
    },
    reset() {
      pending = undefined;
    },
  };
}
