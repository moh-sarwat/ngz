// The bridge the preload script gives the page: exactly two functions, `call` and `on`. It does
// not validate calls: the main process checks every call with zod and answers a bad one with an
// error code. Electron is imported as a type only, so tests can pass a stand-in.
import { CALL_CHANNEL, EVENT_CHANNEL, type NgzBridge, NgzError } from "@ngz/contracts/bridge";
import type { IpcRenderer } from "electron";

type Listener = (payload: unknown) => void;

/** Builds the bridge on top of `ipc`, which is ipcRenderer in the app. */
export function createBridge(
  ipc: Pick<IpcRenderer, "invoke" | "on">,
  report: (message: string, error?: unknown) => void = (message, error) =>
    console.error(`[ngz] ${message}`, error),
): NgzBridge {
  // One IPC listener for all events, however many parts of the UI subscribe.
  const listeners = new Map<string, Set<Listener>>();
  ipc.on(EVENT_CHANNEL, (_e: unknown, name: unknown, payload: unknown) => {
    // The page never sees Electron's event object, which would expose `sender`.
    if (typeof name !== "string") {
      report(`dropped an event whose name is not a string: ${String(name)}`);
      return;
    }
    // A copy, so a listener that unsubscribes while the event is sent does not skip another.
    for (const listener of [...(listeners.get(name) ?? [])]) {
      // Each listener on its own, as the browser does for DOM events: one that throws is
      // reported, and the others still get the event.
      try {
        listener(payload);
      } catch (error) {
        report(`a listener for ${name} failed`, error);
      }
    }
  });

  return {
    call(method, input) {
      return ipc.invoke(CALL_CHANNEL, method, input);
    },
    on(event, listener) {
      if (typeof event !== "string" || typeof listener !== "function") {
        // Electron passes only the message across to the page, not the code.
        throw new NgzError(
          "API_INPUT_INVALID",
          "on(event, listener) needs a string and a function",
        );
      }
      // A function per subscription, so subscribing one function twice still gives two.
      const own: Listener = (payload) => listener(payload);
      const set = listeners.get(event) ?? new Set<Listener>();
      set.add(own);
      listeners.set(event, set);
      return () => {
        set.delete(own);
        if (set.size === 0 && listeners.get(event) === set) listeners.delete(event);
      };
    },
  };
}
