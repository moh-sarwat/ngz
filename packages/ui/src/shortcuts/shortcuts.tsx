// The app's one keyboard listener (ADR-0021). Screens say which actions they handle with
// useShortcut; the provider matches each key press against the registry and calls the
// handler. Keys for actions no screen handles pass through to the page untouched.
import {
  type ResolvedShortcuts,
  resolveShortcuts,
  type ShortcutBinding,
  type ShortcutId,
} from "@ngz/contracts";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ApiClient } from "../api/client.js";
import { createShortcutMatcher, type ShortcutMode } from "./matcher.js";

type Handler = () => void;

interface Registry {
  /** Adds a handler; the newest one for an action runs. Returns a function that removes it. */
  add(id: ShortcutId, handler: Handler): () => void;
  /** True while something shown handles the action. */
  has(id: ShortcutId): boolean;
  /** Runs the action's newest handler, as its keys would (the palette, ADR-0028 §4). */
  run(id: ShortcutId): void;
}

const ShortcutContext = createContext<Registry | undefined>(undefined);

/** The keys in force and the system, for screens that show an action's keys. */
const KeysContext = createContext<{ bindings: readonly ShortcutBinding[]; mac: boolean }>({
  bindings: [],
  mac: false,
});

/** True on macOS, where Mod means Cmd. The sandboxed page has no `process`, so it asks the browser. */
export function isMac(nav: Pick<Navigator, "userAgent"> = navigator): boolean {
  return /Macintosh|Mac OS X/.test(nav.userAgent);
}

/** Typing mode: focus is in a place that takes text. */
export function modeFor(target: EventTarget | null): ShortcutMode {
  if (!(target instanceof HTMLElement)) return "navigating";
  if (target.isContentEditable) return "typing";
  return target.closest("input, textarea, select") === null ? "navigating" : "typing";
}

export function ShortcutProvider({
  bindings,
  mac = isMac(),
  children,
}: {
  bindings: readonly ShortcutBinding[];
  mac?: boolean;
  children: ReactNode;
}) {
  const handlers = useRef(new Map<ShortcutId, Handler[]>());
  const registry = useMemo<Registry>(
    () => ({
      add(id, handler) {
        const list = handlers.current.get(id) ?? [];
        handlers.current.set(id, [...list, handler]);
        return () => {
          const now = handlers.current.get(id) ?? [];
          handlers.current.set(
            id,
            now.filter((h) => h !== handler),
          );
        };
      },
      has: (id) => (handlers.current.get(id)?.length ?? 0) > 0,
      run: (id) => handlers.current.get(id)?.at(-1)?.(),
    }),
    [],
  );

  useEffect(() => {
    const matcher = createShortcutMatcher(bindings, { mac });
    const onKey = (event: KeyboardEvent) => {
      // An input method is composing a character (e.g. Arabic with diacritics): not ours.
      if (event.isComposing || event.defaultPrevented) return;
      const result = matcher.press(event, modeFor(event.target), registry.has, event.timeStamp);
      if (result.kind === "none") return;
      event.preventDefault();
      if (result.kind === "action") registry.run(result.id);
    };
    const onBlur = () => matcher.reset();
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onBlur);
    };
  }, [bindings, mac, registry]);

  const keys = useMemo(() => ({ bindings, mac }), [bindings, mac]);
  return (
    <ShortcutContext.Provider value={registry}>
      <KeysContext.Provider value={keys}>{children}</KeysContext.Provider>
    </ShortcutContext.Provider>
  );
}

/** The keys in force for an action (remaps included), and whether to show Mac key names. */
export function useBinding(id: ShortcutId): { binding: ShortcutBinding | undefined; mac: boolean } {
  const { bindings, mac } = useContext(KeysContext);
  return { binding: bindings.find((b) => b.id === id), mac };
}

/** Runs `handler` when the action's keys are pressed, while this component is shown. */
export function useShortcut(id: ShortcutId, handler: Handler, enabled = true): void {
  const registry = useContext(ShortcutContext);
  if (registry === undefined) throw new Error("useShortcut needs a ShortcutProvider");
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    if (!enabled) return;
    return registry.add(id, () => latest.current());
  }, [registry, id, enabled]);
}

/** What the palette needs: which actions something shown handles now, and a way to run one. */
export function useShortcutRunner(): Pick<Registry, "has" | "run"> {
  const registry = useContext(ShortcutContext);
  if (registry === undefined) throw new Error("useShortcutRunner needs a ShortcutProvider");
  return registry;
}

/** The keys in force, and whether the quick-capture key could be held from other apps. */
export interface KeysInForce extends ResolvedShortcuts {
  readonly quickCaptureTaken: boolean;
}

const DEFAULTS: KeysInForce = { ...resolveShortcuts({}), quickCaptureTaken: false };

/**
 * The keys in force: the defaults, then the open vault's remaps once they arrive, read again
 * whenever ngz.yaml changes or another vault opens. If the remaps cannot be read the defaults stay, and it is logged.
 */
export function useResolvedShortcuts(
  api: ApiClient | undefined,
  log: (error: unknown) => void = (error) => console.error(error),
): KeysInForce {
  const [resolved, setResolved] = useState<KeysInForce>(DEFAULTS);
  const logRef = useRef(log);
  logRef.current = log;
  useEffect(() => {
    if (api === undefined) return;
    let live = true;
    const load = () =>
      api.call("shortcuts.get", {}).then(
        ({ remaps, quickCapture }) => {
          if (!live) return;
          setResolved({ ...resolveShortcuts(remaps), quickCaptureTaken: quickCapture === "taken" });
        },
        (error: unknown) => logRef.current(error),
      );
    void load();
    const stopChanged = api.on("vault.changed", ({ paths }) => {
      if (paths.includes("ngz.yaml")) void load();
    });
    // Another vault, another ngz.yaml.
    const stopSwitched = api.on("vault.switched", () => void load());
    return () => {
      live = false;
      stopChanged();
      stopSwitched();
    };
  }, [api]);
  return resolved;
}
