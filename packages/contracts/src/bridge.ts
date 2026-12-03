// The shape of the bridge the preload script puts on `window.ngz`, and the two IPC channels it
// uses. No zod here: the preload imports this file and stays tiny. The schemas for what travels
// over the channels are in api.ts.
export { NgzError } from "./ngz-error.js";

/** The renderer sends every call on this channel as `(method, input)`. */
export const CALL_CHANNEL = "ngz:call";
/** The main process sends every event on this channel as `(event, payload)`. */
export const EVENT_CHANNEL = "ngz:event";

/**
 * Everything the page can reach in the main process. Untyped on purpose: the main process
 * validates every input and the renderer client (packages/ui) validates every reply, so a
 * value is trusted only after a zod schema has checked it.
 */
export interface NgzBridge {
  /** Runs one API call. Resolves with an `ApiResult`; never rejects for a refused call. */
  call(method: string, input: unknown): Promise<unknown>;
  /** Listens for one event. Returns a function that stops listening. */
  on(event: string, listener: (payload: unknown) => void): () => void;
}
