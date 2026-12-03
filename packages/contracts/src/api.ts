// Every call the UI can make to the main process, and every event the main process can send,
// each defined once as zod schemas (docs/SPEC.md §3). The main process validates inputs, the
// renderer validates outputs and event payloads, so both ends check what crosses the bridge.
import { z } from "zod";
import { NgzErrorCode } from "./errors.js";

/** The calls. Names are `area.verb`; inputs are always objects so fields can be added later. */
export const apiCalls = {
  /** Facts about the running app, for the About screen and support. */
  "app.info": {
    input: z.strictObject({}),
    output: z.strictObject({
      /** The app's version, e.g. `0.1.0`. */
      version: z.string().min(1),
      /** `process.platform` of the main process: `win32`, `darwin` or `linux`. */
      platform: z.string().min(1),
      /** What the start-up check found about SQLite. */
      sqlite: z.strictObject({ version: z.string().min(1), fts5: z.boolean() }),
    }),
  },
} as const;

/** The events. */
export const apiEvents = {
  /** Files in the vault changed on disk (sent from M1.3). */
  "vault.changed": z.strictObject({
    /** The changed paths, from the vault root with `/` separators. */
    paths: z.array(z.string().min(1)),
  }),
} as const;

export type ApiMethod = keyof typeof apiCalls;
export type ApiInput<M extends ApiMethod> = z.infer<(typeof apiCalls)[M]["input"]>;
export type ApiOutput<M extends ApiMethod> = z.infer<(typeof apiCalls)[M]["output"]>;
export type ApiEvent = keyof typeof apiEvents;
export type ApiEventPayload<E extends ApiEvent> = z.infer<(typeof apiEvents)[E]>;

export const API_METHODS = Object.keys(apiCalls) as ApiMethod[];
export const API_EVENTS = Object.keys(apiEvents) as ApiEvent[];

export function isApiMethod(value: unknown): value is ApiMethod {
  return typeof value === "string" && Object.hasOwn(apiCalls, value);
}

export function isApiEvent(value: unknown): value is ApiEvent {
  return typeof value === "string" && Object.hasOwn(apiEvents, value);
}

/**
 * What a call sends back. Errors travel as data, not as a rejected promise: Electron would
 * turn a thrown NgzError into a plain Error and lose its `code`.
 */
export const ApiResult = z.discriminatedUnion("ok", [
  z.strictObject({ ok: z.literal(true), value: z.unknown() }),
  z.strictObject({
    ok: z.literal(false),
    error: z.strictObject({ code: NgzErrorCode, message: z.string() }),
  }),
]);
export type ApiResult = z.infer<typeof ApiResult>;
