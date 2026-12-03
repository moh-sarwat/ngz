// The UI's typed way to reach the main process. It wraps the untyped `window.ngz` bridge from
// the preload script: calls and events are typed from the contracts, and every reply and event
// payload is checked with zod before the UI uses it.
import {
  type ApiEvent,
  type ApiEventPayload,
  type ApiInput,
  type ApiMethod,
  type ApiOutput,
  ApiResult,
  apiCalls,
  apiEvents,
  type NgzBridge,
  NgzError,
} from "@ngz/contracts";

export interface ApiClient {
  /** Runs a call. Rejects with an NgzError whose `code` says why it failed. */
  call<M extends ApiMethod>(method: M, input: ApiInput<M>): Promise<ApiOutput<M>>;
  /**
   * Listens for an event. A payload that fails its schema is reported to `onInvalid` (the
   * console by default) and not passed on. Returns a function that stops listening.
   */
  on<E extends ApiEvent>(event: E, listener: (payload: ApiEventPayload<E>) => void): () => void;
}

export function createApiClient(
  bridge: NgzBridge,
  onInvalid: (error: NgzError) => void = (error) => console.error(error),
): ApiClient {
  return {
    async call(method, input) {
      let raw: unknown;
      try {
        raw = await bridge.call(method, input);
      } catch (cause) {
        // The bridge itself failed (e.g. Electron could not copy a value across).
        throw new NgzError("API_FAILED", `${method}: the bridge failed`, { cause });
      }
      const reply = ApiResult.safeParse(raw);
      if (!reply.success) {
        throw new NgzError("API_OUTPUT_INVALID", `${method}: ${reply.error.message}`);
      }
      if (!reply.data.ok) throw new NgzError(reply.data.error.code, reply.data.error.message);
      const output = apiCalls[method].output.safeParse(reply.data.value);
      if (!output.success) {
        throw new NgzError("API_OUTPUT_INVALID", `${method}: ${output.error.message}`);
      }
      return output.data as ApiOutput<typeof method>;
    },
    on(event, listener) {
      return bridge.on(event, (payload) => {
        const parsed = apiEvents[event].safeParse(payload);
        if (parsed.success) listener(parsed.data as ApiEventPayload<typeof event>);
        else onInvalid(new NgzError("API_OUTPUT_INVALID", `${event}: ${parsed.error.message}`));
      });
    },
  };
}

declare global {
  interface Window {
    /** Put there by the desktop app's preload script; absent in a plain browser. */
    readonly ngz?: NgzBridge;
  }
}

/** The client for this window, or undefined when the page runs outside the desktop app. */
export function windowApiClient(): ApiClient | undefined {
  return window.ngz === undefined ? undefined : createApiClient(window.ngz);
}
