// Serves the built UI on ngz-app://app/ from one folder, with the CSP on every response.
// The path logic is pure so it can be tested without Electron; index.ts wires it to `protocol`.
import { extname, resolve, sep } from "node:path";
import { APP_HOST, APP_SCHEME } from "./security.js";

/** The file types the UI build contains. Anything else is not served. */
const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".map": "application/json; charset=utf-8",
};

export function contentType(file: string): string | undefined {
  return CONTENT_TYPES[extname(file).toLowerCase()];
}

/**
 * The file under `root` that `url` asks for, or undefined when the URL is not ours, leaves
 * `root`, or names a file type the UI does not have. `/` is the UI's index.html.
 */
export function resolveAppFile(root: string, url: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== `${APP_SCHEME}:` || parsed.host !== APP_HOST) return undefined;
  let path: string;
  try {
    path = decodeURIComponent(parsed.pathname);
  } catch {
    return undefined;
  }
  // A backslash separates folders on Windows only; refuse it everywhere so a URL means the
  // same file on every OS.
  if (path.includes("\0") || path.includes("\\")) return undefined;
  if (path === "/" || path === "") path = "/index.html";
  const base = resolve(root);
  const file = resolve(base, `.${path}`);
  if (!file.startsWith(base + sep)) return undefined;
  return contentType(file) === undefined ? undefined : file;
}
