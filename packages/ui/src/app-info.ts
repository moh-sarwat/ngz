// What the placeholder home screen shows under the title: the app's version, or the code of
// the error that stopped it from getting one, so a broken bridge is visible on screen.
import { NgzError, type NgzErrorCode } from "@ngz/contracts";
import type { ApiClient } from "./api/client.js";

export type AppInfoLine =
  | { readonly kind: "version"; readonly version: string }
  | { readonly kind: "error"; readonly code: NgzErrorCode | "NO_BRIDGE" };

/** Never rejects: a failure becomes an `error` line, and is logged with `log`. */
export async function loadAppInfoLine(
  api: ApiClient | undefined,
  log: (error: unknown) => void = (error) => console.error(error),
): Promise<AppInfoLine> {
  if (api === undefined) return { kind: "error", code: "NO_BRIDGE" };
  try {
    const info = await api.call("app.info", {});
    return { kind: "version", version: info.version };
  } catch (error) {
    log(error);
    return { kind: "error", code: error instanceof NgzError ? error.code : "API_FAILED" };
  }
}
