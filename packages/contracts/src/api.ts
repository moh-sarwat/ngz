// Every call the UI can make to the main process, and every event the main process can send,
// each defined once as zod schemas (docs/SPEC.md §3). The main process validates inputs, the
// renderer validates outputs and event payloads, so both ends check what crosses the bridge.
import { z } from "zod";
import { UiLanguage } from "./app-settings.js";
import { CaptureHint, CaptureWarning } from "./capture.js";
import { EntryFrontmatter } from "./entry.js";
import { NgzErrorCode } from "./errors.js";
import { Handle } from "./primitives.js";

/** The calls. Names are `area.verb`; inputs are always objects so fields can be added later. */
export const apiCalls = {
  /**
   * The app's own settings, kept in its settings folder, never in the vault. `language` is
   * the one to show now: `NGZ_LANGUAGE` if set, else the saved choice, else the OS language.
   */
  "settings.get": {
    input: z.strictObject({}),
    output: z.strictObject({ language: UiLanguage }),
  },
  /** Saves the user's choices; fields left out keep their value. Returns the settings now. */
  "settings.set": {
    input: z.strictObject({ language: UiLanguage.optional() }),
    output: z.strictObject({ language: UiLanguage }),
  },
  /**
   * Shortcut remaps from the open vault's ngz.yaml, as written (`{action-id: keys}`). Empty
   * when no vault is open. The UI resolves them against the registry (ADR-0021); a
   * `vault.changed` event naming `ngz.yaml` means they may have changed.
   */
  "shortcuts.get": {
    input: z.strictObject({}),
    output: z.strictObject({ remaps: z.record(z.string(), z.string()) }),
  },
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
  /**
   * Saves one typed line as an entry, as `ngz add` does: tokens and rules, no AI. The entry
   * is on disk when this returns; hints and warnings never mean it was not saved.
   */
  "entry.capture": {
    input: z.strictObject({
      /** The line as typed. Must hold something besides spaces. */
      text: z.string().refine((t) => t.trim() !== "", "there is no text to save"),
    }),
    output: z.strictObject({
      /** Where the entry was saved, from the vault root with `/` separators. */
      path: z.string().min(1),
      entry: EntryFrontmatter,
      hints: z.array(CaptureHint),
      warnings: z.array(CaptureWarning),
      /** Handles added to people.yaml by this save. */
      peopleAdded: z.array(Handle),
    }),
  },
} as const;

/** The events. */
export const apiEvents = {
  /** Files in the vault changed on disk, by the app or another program; the index has them. */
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
