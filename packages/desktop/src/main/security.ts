// The app window's security settings, as plain data and pure functions so they can be tested
// without Electron (CLAUDE.md hard rules 5 and 6). index.ts applies them.
import type { BrowserWindowConstructorOptions, WebPreferences } from "electron";

/** The built UI is served from this scheme, never from file:// (which can read any file). */
export const APP_SCHEME = "ngz-app";
/** The one host of the app scheme. */
export const APP_HOST = "app";
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;
export const APP_ENTRY_URL = `${APP_ORIGIN}/index.html`;

/**
 * The Content-Security-Policy sent with every page of the UI. Only the app's own files may
 * load: no remote scripts, styles, fonts, images or connections, no eval, no inline scripts.
 * In development the Vite dev server needs inline scripts and styles (React Fast Refresh and
 * injected CSS) and a WebSocket for hot reload; the built app never gets those.
 */
export function contentSecurityPolicy(options: { devServerUrl?: string | undefined } = {}): string {
  const dev = options.devServerUrl === undefined ? undefined : new URL(options.devServerUrl);
  const directives: Record<string, string[]> = {
    "default-src": ["'none'"],
    "script-src": ["'self'"],
    "style-src": ["'self'"],
    "img-src": ["'self'", "data:"],
    "font-src": ["'self'"],
    "connect-src": ["'self'"],
    "worker-src": ["'self'"],
    "object-src": ["'none'"],
    "frame-src": ["'none'"],
    "manifest-src": ["'none'"],
    "base-uri": ["'none'"],
    "form-action": ["'none'"],
    "frame-ancestors": ["'none'"],
  };
  if (dev !== undefined) {
    directives["script-src"]?.push("'unsafe-inline'");
    directives["style-src"]?.push("'unsafe-inline'");
    directives["connect-src"]?.push(`ws://${dev.host}`);
  }
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

/**
 * The dev server URL electron-vite passes in `ELECTRON_RENDERER_URL`, accepted only in an
 * unpackaged app and only on this machine, so the variable can never point the app at a
 * remote page.
 */
export function devServerUrl(value: string | undefined, isPackaged: boolean): string | undefined {
  if (isPackaged || value === undefined || value === "") return undefined;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  return url.protocol === "http:" && local ? url.origin : undefined;
}

/** The origin the UI is loaded from: the dev server, or the app scheme. */
export function uiOrigin(devUrl: string | undefined): string {
  return devUrl ?? APP_ORIGIN;
}

/**
 * Whether two URLs share a scheme and host. Not `URL.origin`: Node gives every non-web scheme
 * (ngz-app:, file:) the origin "null", which would make them all equal.
 */
function sameOrigin(a: URL, b: URL): boolean {
  return a.protocol === b.protocol && a.host === b.host && a.host !== "";
}

/** Whether a page may move to `url`. Only within the UI's own origin; everything else stays. */
export function isAllowedNavigation(url: string, origin: string): boolean {
  try {
    return sameOrigin(new URL(url), new URL(origin));
  } catch {
    return false;
  }
}

/**
 * Whether the renderer may load `url` at all. The UI's own origin, in-page data and blobs,
 * and DevTools. Every other request, above all anything on the network, is cancelled.
 */
export function isAllowedRequest(url: string, origin: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (["data:", "blob:", "devtools:"].includes(parsed.protocol)) return true;
  const o = new URL(origin);
  if (sameOrigin(parsed, o)) return true;
  // Vite's hot-reload WebSocket, on the dev server's host.
  return o.protocol === "http:" && parsed.protocol === "ws:" && parsed.host === o.host;
}

/**
 * The main window. Every renderer setting that could reach Node or the network is off; the
 * preload script at `preload` is the page's only way to the main process.
 */
export function mainWindowOptions(preload: string): BrowserWindowConstructorOptions {
  return {
    width: 1100,
    height: 760,
    minWidth: 480,
    minHeight: 360,
    show: false,
    title: "NGZ",
    webPreferences: webPreferences(preload),
  };
}

/** The quick-capture window's width; its height follows its content (ADR-0029). */
export const QUICK_WIDTH = 640;
/** Its height before the page has measured itself, and the most it grows to. */
export const QUICK_HEIGHT = { start: 120, max: 520 } as const;

/**
 * The quick-capture window (ADR-0029): small, with no frame, above other apps and out of the
 * taskbar. The same locked-down page settings as the main window.
 */
export function quickWindowOptions(preload: string): BrowserWindowConstructorOptions {
  return {
    width: QUICK_WIDTH,
    height: QUICK_HEIGHT.start,
    useContentSize: true,
    show: false,
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    title: "NGZ",
    webPreferences: webPreferences(preload),
  };
}

/** Where on the screen, in the middle across and a fifth of the way down, like a launcher. */
export function quickWindowPosition(
  workArea: { x: number; y: number; width: number; height: number },
  width: number,
): { x: number; y: number } {
  return {
    x: Math.round(workArea.x + (workArea.width - width) / 2),
    y: Math.round(workArea.y + workArea.height / 5),
  };
}

/** The window's height for content of `height` CSS pixels: never 0, never off the screen. */
export function quickWindowHeight(height: number): number {
  return Math.min(Math.max(Math.ceil(height), 1), QUICK_HEIGHT.max);
}

function webPreferences(preload: string): WebPreferences {
  return {
    preload,
    contextIsolation: true,
    nodeIntegration: false,
    nodeIntegrationInWorker: false,
    nodeIntegrationInSubFrames: false,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
    webviewTag: false,
    navigateOnDragDrop: false,
    safeDialogs: true,
    // On Linux, Electron's spellchecker downloads dictionaries from the network (rule 5).
    spellcheck: false,
  };
}
