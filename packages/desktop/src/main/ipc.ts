// The main-process end of the bridge. Every call is checked before it runs: it must come from
// the app's own UI, name a call in the contracts, and carry an input its schema accepts
// (CLAUDE.md hard rule 6). Pure functions, so they are tested without Electron; index.ts wires
// them to ipcMain.
import {
  type ApiEvent,
  type ApiEventPayload,
  type ApiInput,
  type ApiMethod,
  type ApiOutput,
  type ApiResult,
  apiCalls,
  apiEvents,
  EVENT_CHANNEL,
  isApiMethod,
  NgzError,
} from "@ngz/contracts";
import { isAllowedNavigation } from "./security.js";

/** One function per call in the contracts; the compiler makes sure none is missing. */
export type ApiHandlers = {
  [M in ApiMethod]: (input: ApiInput<M>) => ApiOutput<M> | Promise<ApiOutput<M>>;
};

export interface CallContext {
  /** The URL of the frame that sent the call, or undefined if Electron no longer knows it. */
  readonly senderUrl: string | undefined;
  /** The UI's origin; calls from anywhere else are refused. */
  readonly origin: string;
  /** Where unexpected errors are written; NgzErrors are expected and are not logged. */
  readonly log: (message: string, error: unknown) => void;
}

function refuse(code: NgzError["code"], message: string): ApiResult {
  return { ok: false, error: { code, message } };
}

/** Checks and runs one call. Never throws: every failure comes back as `{ ok: false }`. */
export async function handleCall(
  handlers: ApiHandlers,
  method: unknown,
  input: unknown,
  context: CallContext,
): Promise<ApiResult> {
  if (context.senderUrl === undefined || !isAllowedNavigation(context.senderUrl, context.origin)) {
    return refuse("API_SENDER_REFUSED", "the call did not come from the app's own page");
  }
  if (!isApiMethod(method)) {
    return refuse("API_UNKNOWN_CALL", `no call named ${JSON.stringify(String(method))}`);
  }
  const parsed = apiCalls[method].input.safeParse(input);
  if (!parsed.success) {
    return refuse("API_INPUT_INVALID", `${method}: ${parsed.error.message}`);
  }
  try {
    // The cast joins the per-call types back together; `parsed` matched this call's schema.
    const run = handlers[method] as (input: unknown) => unknown;
    return { ok: true, value: await run(parsed.data) };
  } catch (error) {
    if (error instanceof NgzError) return refuse(error.code, error.message);
    context.log(`${method} failed`, error);
    return refuse("API_FAILED", `${method} failed unexpectedly`);
  }
}

/** The part of Electron's WebContents that sending an event needs. */
export interface EventSink {
  isDestroyed(): boolean;
  send(channel: string, ...args: unknown[]): void;
}

/**
 * Sends one event to a window. The payload is checked first, so a bug in the main process
 * shows up here rather than as a confusing failure in the UI.
 */
export function sendEvent<E extends ApiEvent>(
  target: EventSink,
  event: E,
  payload: ApiEventPayload<E>,
): void {
  const checked = apiEvents[event].safeParse(payload);
  if (!checked.success) {
    throw new NgzError("API_OUTPUT_INVALID", `${event}: ${checked.error.message}`, {
      cause: checked.error,
    });
  }
  if (!target.isDestroyed()) target.send(EVENT_CHANNEL, event, checked.data);
}
