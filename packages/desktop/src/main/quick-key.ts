// The quick-capture key, held from every app through the operating system (ADR-0029). It
// follows the open vault's remap of `capture.quick` (ADR-0021): each sync registers the key in
// force, and only changes anything when that key changed. No Electron here: index.ts passes
// in `globalShortcut`, so tests use a fake.
import { resolveShortcuts } from "@ngz/contracts";
import { toAccelerator } from "./accelerator.js";

/** The part of Electron's `globalShortcut` this needs. */
export interface SystemKeys {
  /** False when the system or another app already holds the key. */
  register(accelerator: string, callback: () => void): boolean;
  unregister(accelerator: string): void;
}

/** `on`: pressing the key in any app runs the action. `taken`: something else holds it. */
export type QuickKeyState = "on" | "taken";

export class QuickKey {
  readonly #keys: SystemKeys;
  readonly #action: () => void;
  readonly #log: (message: string, error: unknown) => void;
  #accelerator: string | undefined;
  #state: QuickKeyState = "taken";

  constructor(options: {
    keys: SystemKeys;
    /** What the key does: open the quick-capture window. */
    action: () => void;
    log: (message: string, error: unknown) => void;
  }) {
    this.#keys = options.keys;
    this.#action = options.action;
    this.#log = options.log;
  }

  /** Holds the key the remaps give `capture.quick` (its default without one), and says if it could. */
  sync(remaps: Readonly<Record<string, string>>): QuickKeyState {
    const binding = resolveShortcuts(remaps).bindings.find((b) => b.id === "capture.quick");
    const accelerator = binding === undefined ? undefined : toAccelerator(binding.sequence);
    if (accelerator === this.#accelerator) return this.#state;
    this.release();
    this.#accelerator = accelerator;
    this.#state = accelerator !== undefined && this.#register(accelerator) ? "on" : "taken";
    return this.#state;
  }

  get state(): QuickKeyState {
    return this.#state;
  }

  /** Gives the key back to the system: when the app quits, or before holding another. */
  release(): void {
    if (this.#accelerator !== undefined && this.#state === "on") {
      this.#keys.unregister(this.#accelerator);
    }
    this.#accelerator = undefined;
    this.#state = "taken";
  }

  #register(accelerator: string): boolean {
    try {
      return this.#keys.register(accelerator, this.#action);
    } catch (error) {
      // Electron throws for a key it can't hold at all; that is "taken" too.
      this.#log(`could not hold ${accelerator}`, error);
      return false;
    }
  }
}
