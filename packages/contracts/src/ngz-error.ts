// The error class, kept apart from errors.ts so the preload script can use it without bundling
// zod: the code list is imported as a type only, which disappears when compiled.
import type { NgzErrorCode } from "./errors.js";

/** The error core throws. `code` is stable; `message` is for logs, not for the UI. */
export class NgzError extends Error {
  override readonly name = "NgzError";
  readonly code: NgzErrorCode;

  constructor(code: NgzErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.code = code;
  }
}
