// The shortcut registry: every action the user can take by keyboard, its default keys and
// where it works (docs/SPEC.md "UX & keyboard", ADR-0021). The cheat sheet, docs/SHORTCUTS.md
// and the key matcher all read this one list. Keys are written as English key labels and bound
// to physical key positions (`KeyboardEvent.code`), so they work with an Arabic layout active.

/**
 * Where an action works.
 * - `global`: from any app, through the operating system (quick capture).
 * - `app`: anywhere in the app. Keys with Ctrl, Alt, Cmd or Mod also work while typing,
 *   except `undo`: a text box keeps `Ctrl/Cmd+Z` for undoing what was typed.
 * - `input`: while typing in the capture input.
 * - `list`, `project`, `timeline`, `problems`, `review`: while navigating that kind of screen.
 * - `setup`: on the first-run screens. As with `app`, keys with Ctrl, Alt, Cmd or Mod also
 *   work while typing.
 */
export type ShortcutWhere =
  | "global"
  | "app"
  | "input"
  | "list"
  | "project"
  | "timeline"
  | "problems"
  | "review"
  | "setup";

export interface ShortcutAction {
  /** Stable id, used in `ngz.yaml` remaps and in the UI strings (`shortcuts.actions.<id>`). */
  readonly id: string;
  /** The default key, as an English key label (see parseShortcut). */
  readonly keys: string;
  readonly where: ShortcutWhere;
}

/** Every action, in cheat-sheet order. Later milestones add theirs (briefs, review, meetings). */
export const SHORTCUT_ACTIONS = [
  { id: "capture.quick", keys: "Ctrl+Alt+N", where: "global" },
  { id: "palette.open", keys: "Mod+K", where: "app" },
  { id: "search.open", keys: "/", where: "app" },
  { id: "help.shortcuts", keys: "?", where: "app" },
  { id: "dialog.close", keys: "Esc", where: "app" },
  { id: "input.focus", keys: "N", where: "app" },
  { id: "go.capture", keys: "G C", where: "app" },
  { id: "go.project", keys: "G P", where: "app" },
  { id: "go.timeline", keys: "G T", where: "app" },
  { id: "go.inbox", keys: "G I", where: "app" },
  { id: "go.problems", keys: "G X", where: "app" },
  { id: "language.switch", keys: "Mod+Shift+L", where: "app" },
  { id: "undo", keys: "Mod+Z", where: "app" },
  { id: "backup.toggle", keys: "Mod+Shift+B", where: "app" },
  { id: "app.quit", keys: "Mod+Q", where: "app" },
  { id: "entry.save", keys: "Enter", where: "input" },
  { id: "entry.newLine", keys: "Shift+Enter", where: "input" },
  { id: "entry.acceptChips", keys: "Tab", where: "input" },
  { id: "entry.saveAsTyped", keys: "Mod+Enter", where: "input" },
  { id: "entry.createProject", keys: "Alt+Enter", where: "input" },
  { id: "entry.editLast", keys: "Up", where: "input" },
  { id: "input.leave", keys: "Esc", where: "input" },
  { id: "list.next", keys: "J", where: "list" },
  { id: "list.previous", keys: "K", where: "list" },
  { id: "list.open", keys: "Enter", where: "list" },
  { id: "list.edit", keys: "E", where: "list" },
  { id: "list.resolve", keys: "X", where: "list" },
  { id: "list.changeType", keys: "T", where: "list" },
  { id: "list.changeProject", keys: "P", where: "list" },
  { id: "list.changeDate", keys: "D", where: "list" },
  { id: "list.trash", keys: "Del", where: "list" },
  { id: "project.setStatus", keys: "S", where: "project" },
  { id: "project.rename", keys: "R", where: "project" },
  { id: "timeline.when", keys: "W", where: "timeline" },
  { id: "timeline.filter", keys: "F", where: "timeline" },
  { id: "timeline.clearFilter", keys: "Shift+F", where: "timeline" },
  { id: "problems.reveal", keys: "O", where: "problems" },
  { id: "vault.open", keys: "Mod+O", where: "setup" },
  { id: "vault.create", keys: "Mod+N", where: "setup" },
  { id: "setup.continue", keys: "Mod+Shift+Enter", where: "setup" },
] as const satisfies readonly ShortcutAction[];

export type ShortcutId = (typeof SHORTCUT_ACTIONS)[number]["id"];

export function isShortcutId(value: string): value is ShortcutId {
  return SHORTCUT_ACTIONS.some((a) => a.id === value);
}

/**
 * One key press. `mod` is Ctrl on Windows and Linux and Cmd on macOS; `ctrl` and `meta` are
 * those keys on every system. The matcher works out which real keys `mod` means.
 */
export interface KeyChord {
  readonly code: string;
  readonly mod: boolean;
  readonly ctrl: boolean;
  readonly alt: boolean;
  readonly shift: boolean;
  readonly meta: boolean;
}

/** One key press, or two pressed one after the other (`G P`). */
export type KeySequence = readonly KeyChord[];

const NAMED_KEYS: Readonly<Record<string, string>> = {
  enter: "Enter",
  return: "Enter",
  esc: "Escape",
  escape: "Escape",
  tab: "Tab",
  space: "Space",
  backspace: "Backspace",
  del: "Delete",
  delete: "Delete",
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
  "↑": "ArrowUp",
  "↓": "ArrowDown",
  "←": "ArrowLeft",
  "→": "ArrowRight",
  home: "Home",
  end: "End",
  pageup: "PageUp",
  pagedown: "PageDown",
  insert: "Insert",
  "/": "Slash",
  ",": "Comma",
  ".": "Period",
  ";": "Semicolon",
  "'": "Quote",
  "[": "BracketLeft",
  "]": "BracketRight",
  "-": "Minus",
  "=": "Equal",
  "`": "Backquote",
  "\\": "Backslash",
};

/** Characters typed with Shift on an English (US) keyboard, and the key that types them. */
const SHIFTED_KEYS: Readonly<Record<string, string>> = {
  "?": "Slash",
  "<": "Comma",
  ">": "Period",
  ":": "Semicolon",
  '"': "Quote",
  "{": "BracketLeft",
  "}": "BracketRight",
  _: "Minus",
  "+": "Equal",
  "~": "Backquote",
  "|": "Backslash",
  "!": "Digit1",
  "@": "Digit2",
  "#": "Digit3",
  $: "Digit4",
  "%": "Digit5",
  "^": "Digit6",
  "&": "Digit7",
  "*": "Digit8",
  "(": "Digit9",
  ")": "Digit0",
};

const MODIFIERS = ["mod", "ctrl", "alt", "shift", "meta"] as const;
type Modifier = (typeof MODIFIERS)[number];

const MODIFIER_NAMES: Readonly<Record<string, Modifier>> = {
  mod: "mod",
  ctrl: "ctrl",
  control: "ctrl",
  alt: "alt",
  option: "alt",
  shift: "shift",
  cmd: "meta",
  command: "meta",
  meta: "meta",
};

/** The `KeyboardEvent.code` for a key label, and whether the label itself implies Shift. */
function keyCode(label: string): { code: string; shift: boolean } | undefined {
  const lower = label.toLowerCase();
  if (/^[a-z]$/.test(lower)) return { code: `Key${lower.toUpperCase()}`, shift: false };
  if (/^[0-9]$/.test(lower)) return { code: `Digit${lower}`, shift: false };
  const f = /^f([1-9]|1[0-2])$/.exec(lower);
  if (f !== null) return { code: `F${f[1]}`, shift: false };
  const named = NAMED_KEYS[lower];
  if (named !== undefined) return { code: named, shift: false };
  const shifted = SHIFTED_KEYS[label];
  if (shifted !== undefined) return { code: shifted, shift: true };
  return undefined;
}

function parseChord(text: string): KeyChord | undefined {
  // `+` joins keys, so a lone `+` or a trailing `++` names the + key itself.
  const parts =
    text === "+"
      ? ["+"]
      : text.endsWith("++")
        ? [...text.slice(0, -2).split("+"), "+"]
        : text.split("+");
  const key = parts.pop();
  if (key === undefined || key === "") return undefined;
  const chord = { mod: false, ctrl: false, alt: false, shift: false, meta: false };
  for (const part of parts) {
    const modifier = MODIFIER_NAMES[part.toLowerCase()];
    if (modifier === undefined || chord[modifier]) return undefined;
    chord[modifier] = true;
  }
  const found = keyCode(key);
  if (found === undefined) return undefined;
  if (found.shift && chord.shift) return undefined; // `Shift+?`: write `?` alone.
  // Mod already means Ctrl (or Cmd on macOS); naming both is a mistake.
  if (chord.mod && (chord.ctrl || chord.meta)) return undefined;
  return { code: found.code, ...chord, shift: chord.shift || found.shift };
}

/**
 * Reads a key written as English key labels: `Ctrl+Alt+N`, `Mod+K`, `?`, `Shift+Enter`, or
 * two keys pressed one after the other, separated by a space: `G P`. Names ignore case.
 * Undefined if it cannot be read, or names more than two keys in a row.
 */
export function parseShortcut(text: string): KeySequence | undefined {
  const words = text.trim().split(/\s+/);
  if (words.length === 0 || words.length > 2 || words[0] === "") return undefined;
  const chords: KeyChord[] = [];
  for (const word of words) {
    const chord = parseChord(word);
    if (chord === undefined) return undefined;
    chords.push(chord);
  }
  return chords;
}

/** Same keys, same modifiers. */
export function sameChord(a: KeyChord, b: KeyChord): boolean {
  return MODIFIERS.every((m) => a[m] === b[m]) && a.code === b.code;
}

/** True when `a` is `b`, or one starts the other (`G` and `G P` can't both be used). */
function overlaps(a: KeySequence, b: KeySequence): boolean {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i];
    const y = b[i];
    if (x === undefined || y === undefined || !sameChord(x, y)) return false;
  }
  return true;
}

function hasCommandModifier(sequence: KeySequence): boolean {
  const first = sequence[0];
  return first !== undefined && (first.mod || first.ctrl || first.alt || first.meta);
}

/**
 * App-wide actions whose keys a text box keeps for itself: there `Ctrl/Cmd+Z` undoes typing,
 * and NGZ's undo works only outside text boxes (ADR-0024 addendum, M1.8c).
 */
const LEFT_TO_TEXT_BOXES: ReadonlySet<string> = new Set(["undo"]);

/**
 * Whether keys for an action that works in `where` are live while typing in an input, and
 * while navigating. App-wide keys with Ctrl, Alt, Cmd or Mod also work while typing, except
 * the keys of an action a text box keeps for itself (`undo`).
 */
export function shortcutModes(
  where: ShortcutWhere,
  sequence: KeySequence,
  id?: string,
): { typing: boolean; navigating: boolean } {
  switch (where) {
    case "global":
      return { typing: false, navigating: false };
    case "input":
      return { typing: true, navigating: false };
    case "app":
    case "setup": {
      const kept = id !== undefined && LEFT_TO_TEXT_BOXES.has(id);
      return { typing: hasCommandModifier(sequence) && !kept, navigating: true };
    }
    default:
      return { typing: false, navigating: true };
  }
}

/** Two actions clash when their keys overlap and both can be live at once. */
function clash(
  a: { id: string; where: ShortcutWhere; sequence: KeySequence },
  b: { id: string; where: ShortcutWhere; sequence: KeySequence },
): boolean {
  if (a.where === "global" || b.where === "global") {
    return a.where === b.where && overlaps(a.sequence, b.sequence);
  }
  const ma = shortcutModes(a.where, a.sequence, a.id);
  const mb = shortcutModes(b.where, b.sequence, b.id);
  const together = (ma.typing && mb.typing) || (ma.navigating && mb.navigating);
  return together && overlaps(a.sequence, b.sequence);
}

export interface ShortcutBinding {
  readonly id: ShortcutId;
  readonly where: ShortcutWhere;
  /** The key as written: the default, or the user's remap. For display. */
  readonly keys: string;
  readonly sequence: KeySequence;
  /** True when the key came from `ngz.yaml`. */
  readonly remapped: boolean;
}

/** A remap in `ngz.yaml` that was not used; the action keeps its default key. */
export type ShortcutRemapWarning =
  | { readonly code: "UNKNOWN_ACTION"; readonly action: string; readonly keys: string }
  | { readonly code: "UNREADABLE_KEYS"; readonly action: ShortcutId; readonly keys: string }
  /** A key used from any app must be one key with Ctrl, Alt, Cmd or Mod (ADR-0029). */
  | { readonly code: "GLOBAL_NEEDS_MODIFIER"; readonly action: ShortcutId; readonly keys: string }
  | {
      readonly code: "KEYS_TAKEN";
      readonly action: ShortcutId;
      readonly keys: string;
      /** The action that has these keys. */
      readonly takenBy: ShortcutId;
    };

export interface ResolvedShortcuts {
  /** One binding per action, in registry order. */
  readonly bindings: readonly ShortcutBinding[];
  readonly warnings: readonly ShortcutRemapWarning[];
}

/**
 * The keys in force: each action's default, replaced by its remap from `ngz.yaml` when the
 * remap can be used (ADR-0021). A remap that names no action, cannot be read, or clashes with
 * another action's key is left out with a warning, and every other remap still applies.
 */
export function resolveShortcuts(remaps: Readonly<Record<string, string>>): ResolvedShortcuts {
  const warnings: ShortcutRemapWarning[] = [];
  const bindings: ShortcutBinding[] = SHORTCUT_ACTIONS.map((action) => ({
    id: action.id,
    where: action.where,
    keys: action.keys,
    sequence: defaultSequence(action),
    remapped: false,
  }));
  for (const [action, keys] of Object.entries(remaps)) {
    if (!isShortcutId(action)) {
      warnings.push({ code: "UNKNOWN_ACTION", action, keys });
      continue;
    }
    const sequence = parseShortcut(keys);
    if (sequence === undefined) {
      warnings.push({ code: "UNREADABLE_KEYS", action, keys });
      continue;
    }
    const at = bindings.findIndex((b) => b.id === action);
    const current = bindings[at];
    if (current === undefined) continue;
    // It takes the key from every other app, so not a plain key or a sequence (ADR-0029).
    if (current.where === "global" && (sequence.length !== 1 || !hasCommandModifier(sequence))) {
      warnings.push({ code: "GLOBAL_NEEDS_MODIFIER", action, keys });
      continue;
    }
    bindings[at] = { ...current, keys: keys.trim(), sequence, remapped: true };
  }
  // Clashes: a remapped key loses to the one it clashes with, so defaults never move. When
  // two remaps clash, the later one in the file loses.
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < bindings.length && !changed; i++) {
      const b = bindings[i];
      if (b === undefined || !b.remapped) continue;
      const other = bindings.find((o) => o.id !== b.id && clash(o, b) && !laterRemap(o, b, remaps));
      if (other === undefined) continue;
      warnings.push({ code: "KEYS_TAKEN", action: b.id, keys: b.keys, takenBy: other.id });
      const action = SHORTCUT_ACTIONS.find((a) => a.id === b.id);
      if (action === undefined) continue;
      bindings[i] = { ...b, keys: action.keys, sequence: defaultSequence(action), remapped: false };
      changed = true;
    }
  }
  return { bindings, warnings };
}

/** True when `o` is a remap written after `b`'s in the file, so `o` is the one to drop. */
function laterRemap(
  o: ShortcutBinding,
  b: ShortcutBinding,
  remaps: Readonly<Record<string, string>>,
): boolean {
  if (!o.remapped) return false;
  const order = Object.keys(remaps);
  return order.indexOf(o.id) > order.indexOf(b.id);
}

function defaultSequence(action: ShortcutAction): KeySequence {
  const sequence = parseShortcut(action.keys);
  if (sequence === undefined) throw new Error(`shortcut ${action.id}: cannot read ${action.keys}`);
  return sequence;
}

/** Labels for keys whose code is not simply a letter, digit or F-key. */
const CODE_LABELS: Readonly<Record<string, string>> = {
  Enter: "Enter",
  Escape: "Esc",
  Tab: "Tab",
  Space: "Space",
  Backspace: "Backspace",
  Delete: "Del",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  Insert: "Insert",
  ...Object.fromEntries(
    Object.entries(NAMED_KEYS)
      .filter(([label]) => label.length === 1 && !"↑↓←→".includes(label))
      .map(([label, code]) => [code, label]),
  ),
};

/** The character Shift and this key type on an English (US) keyboard, e.g. Slash → `?`. */
const SHIFTED_LABELS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(SHIFTED_KEYS).map(([label, code]) => [code, label]),
);

function keyLabel(code: string): string {
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter?.[1] !== undefined) return letter[1];
  const digit = /^Digit([0-9])$/.exec(code);
  if (digit?.[1] !== undefined) return digit[1];
  return CODE_LABELS[code] ?? code;
}

/**
 * The keys of one chord as shown to people, in the order they are held: `["Ctrl", "Shift",
 * "L"]`. Mod becomes Ctrl, or Cmd on macOS (`mac`). A key that Shift turns into a character is
 * shown as that character alone: Shift and `/` is `?`. Key names stay in English in every UI
 * language, as printed on the keys.
 */
export function chordLabels(chord: KeyChord, mac: boolean): string[] {
  const shifted = chord.shift ? SHIFTED_LABELS[chord.code] : undefined;
  const labels: string[] = [];
  if (chord.ctrl || (chord.mod && !mac)) labels.push("Ctrl");
  if (chord.alt) labels.push(mac ? "Option" : "Alt");
  if (chord.shift && shifted === undefined) labels.push("Shift");
  if (chord.meta || (chord.mod && mac)) labels.push(mac ? "Cmd" : "Meta");
  labels.push(shifted ?? keyLabel(chord.code));
  return labels;
}

/** The registry's own clashes; a test keeps this empty. */
export function defaultShortcutClashes(): Array<[ShortcutId, ShortcutId]> {
  const all = SHORTCUT_ACTIONS.map((a) => ({
    id: a.id,
    where: a.where,
    sequence: defaultSequence(a),
  }));
  const found: Array<[ShortcutId, ShortcutId]> = [];
  all.forEach((a, i) => {
    for (const b of all.slice(i + 1)) if (clash(a, b)) found.push([a.id, b.id]);
  });
  return found;
}
