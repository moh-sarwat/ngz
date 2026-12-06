// Turns a key from the shortcut registry (ADR-0021) into an Electron accelerator, the form
// `globalShortcut` takes for the quick-capture key (ADR-0029). Pure, so it is tested without
// Electron.
import type { KeySequence } from "@ngz/contracts";

/** Accelerator names for keys whose `KeyboardEvent.code` is not a letter, digit or F-key. */
const CODE_KEYS: Readonly<Record<string, string>> = {
  Enter: "Enter",
  Escape: "Esc",
  Tab: "Tab",
  Space: "Space",
  Backspace: "Backspace",
  Delete: "Delete",
  Insert: "Insert",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  Slash: "/",
  Comma: ",",
  Period: ".",
  Semicolon: ";",
  Quote: "'",
  BracketLeft: "[",
  BracketRight: "]",
  Minus: "-",
  Equal: "=",
  Backquote: "`",
  Backslash: "\\",
};

function keyName(code: string): string | undefined {
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter !== null) return letter[1];
  const digit = /^Digit([0-9])$/.exec(code);
  if (digit !== null) return digit[1];
  if (/^F([1-9]|1[0-2])$/.test(code)) return code;
  return CODE_KEYS[code];
}

/**
 * The accelerator for one key press, like `CommandOrControl+Alt+N`. Undefined for a
 * two-key sequence, which no system can bind from every app.
 */
export function toAccelerator(sequence: KeySequence): string | undefined {
  const [chord, ...rest] = sequence;
  if (chord === undefined || rest.length > 0) return undefined;
  const key = keyName(chord.code);
  if (key === undefined) return undefined;
  const parts: string[] = [];
  if (chord.mod) parts.push("CommandOrControl");
  if (chord.ctrl) parts.push("Control");
  // Super is the Windows key on Windows and Linux, and Cmd on macOS.
  if (chord.meta) parts.push("Super");
  if (chord.alt) parts.push("Alt");
  if (chord.shift) parts.push("Shift");
  return [...parts, key].join("+");
}
