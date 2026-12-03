// The Electron main process: one hardened window showing the UI from packages/ui.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { CALL_CHANNEL } from "@ngz/contracts";
import { app, BrowserWindow, dialog, ipcMain, protocol, session } from "electron";
import { contentType, resolveAppFile } from "./app-protocol.js";
import { type ApiHandlers, handleCall } from "./ipc.js";
import {
  APP_ENTRY_URL,
  APP_SCHEME,
  contentSecurityPolicy,
  devServerUrl,
  isAllowedNavigation,
  isAllowedRequest,
  mainWindowOptions,
  uiOrigin,
} from "./security.js";
import { checkSqlite, type StartupReport } from "./startup-check.js";

declare global {
  /** What the start-up check found; read by the end-to-end test and, later, an About screen. */
  var ngzStartupReport: StartupReport | undefined;
}

// Tests start the app with its own settings folder so they never touch the user's.
const userDataDir = process.env.NGZ_USER_DATA_DIR;
if (userDataDir !== undefined && userDataDir !== "") app.setPath("userData", userDataDir);

const devUrl = devServerUrl(process.env.ELECTRON_RENDERER_URL, app.isPackaged);
const origin = uiOrigin(devUrl);
const csp = contentSecurityPolicy({ devServerUrl: devUrl });
// electron-vite builds main to out/main, the preload to out/preload and the UI to out/renderer.
const rendererDir = join(import.meta.dirname, "../renderer");
const preloadPath = join(import.meta.dirname, "../preload/index.cjs");

protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);
app.enableSandbox();

function serveUi(): void {
  protocol.handle(APP_SCHEME, async (request) => {
    const file = resolveAppFile(rendererDir, request.url);
    const type = file === undefined ? undefined : contentType(file);
    if (file === undefined || type === undefined) return new Response(null, { status: 404 });
    try {
      return new Response(await readFile(file), {
        headers: {
          "content-type": type,
          "content-security-policy": csp,
          "x-content-type-options": "nosniff",
        },
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}

function lockDownSession(): void {
  const s = session.defaultSession;
  s.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  s.setPermissionCheckHandler(() => false);
  s.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !isAllowedRequest(details.url, origin) });
  });
  if (devUrl !== undefined) {
    // The dev server sends no CSP, so add it here. The built UI gets it from serveUi().
    s.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: { ...details.responseHeaders, "Content-Security-Policy": [csp] },
      });
    });
  }
}

app.on("web-contents-created", (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event, url) => {
    if (!isAllowedNavigation(url, origin)) event.preventDefault();
  });
  contents.on("will-redirect", (event, url) => {
    if (!isAllowedNavigation(url, origin)) event.preventDefault();
  });
  contents.on("will-attach-webview", (event) => event.preventDefault());
});

/** Answers the UI's calls. Each call is checked by handleCall before its handler runs. */
function serveApi(startup: StartupReport): void {
  const handlers: ApiHandlers = {
    "app.info": () => ({
      version: app.getVersion(),
      platform: process.platform,
      sqlite: { version: startup.sqliteVersion, fts5: startup.fts5 },
    }),
  };
  ipcMain.handle(CALL_CHANNEL, (event, method: unknown, input: unknown) =>
    handleCall(handlers, method, input, {
      senderUrl: event.senderFrame?.url,
      origin,
      log: (message, error) => console.error(`[ngz] ${message}`, error),
    }),
  );
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow(mainWindowOptions(preloadPath));
  win.once("ready-to-show", () => win.show());
  void win.loadURL(devUrl === undefined ? APP_ENTRY_URL : `${devUrl}/`);
  return win;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win === undefined) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app
    .whenReady()
    .then(() => {
      const startup = checkSqlite();
      globalThis.ngzStartupReport = startup;
      serveUi();
      serveApi(startup);
      lockDownSession();
      createMainWindow();
      app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
      });
    })
    .catch((error: unknown) => {
      const detail = error instanceof Error ? error.message : String(error);
      dialog.showErrorBox("NGZ could not start", detail);
      app.exit(1);
    });
}
