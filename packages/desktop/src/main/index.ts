// The Electron main process: one hardened window showing the UI from packages/ui.
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { type AppSettingsFile, CALL_CHANNEL, NgzError } from "@ngz/contracts";
import { app, BrowserWindow, dialog, ipcMain, protocol, session } from "electron";
import { contentType, resolveAppFile } from "./app-protocol.js";
import { AppSettingsStore, resolveLanguage } from "./app-settings.js";
import { type ApiHandlers, handleCall, sendEvent } from "./ipc.js";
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
import { VaultService } from "./vault-service.js";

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

const log = (message: string, error: unknown) => console.error(`[ngz] ${message}`, error);

/**
 * Opens the vault named by NGZ_VAULT, the variable the CLI reads too. Until the first-run
 * screen (M1.6) lets the user pick one, this is the only way to open a vault. Undefined
 * when none is set or it cannot be opened; calls that need a vault then say so.
 */
async function openVault(): Promise<VaultService | undefined> {
  const dir = process.env.NGZ_VAULT;
  if (dir === undefined || dir === "") return undefined;
  try {
    return await VaultService.open({
      vault: resolve(dir),
      onChanged: (paths) => {
        for (const win of BrowserWindow.getAllWindows()) {
          sendEvent(win.webContents, "vault.changed", { paths });
        }
      },
      log,
    });
  } catch (error) {
    log(`could not open the vault at ${dir}`, error);
    return undefined;
  }
}

async function requireVault(opening: Promise<VaultService | undefined>): Promise<VaultService> {
  const service = await opening;
  if (service === undefined) throw new NgzError("VAULT_NOT_OPEN", "no vault is open");
  return service;
}

/** Answers the UI's calls. Each call is checked by handleCall before its handler runs. */
function serveApi(startup: StartupReport, vault: Promise<VaultService | undefined>): void {
  const settings = new AppSettingsStore(join(app.getPath("userData"), "settings.json"), log);
  // NGZ_LANGUAGE (en or ar) starts the app in that language, for tests and review.
  const language = (saved: AppSettingsFile) =>
    resolveLanguage(process.env.NGZ_LANGUAGE, saved.language, app.getPreferredSystemLanguages());
  const handlers: ApiHandlers = {
    "settings.get": async () => ({ language: language(await settings.read()) }),
    "settings.set": async (changes) => ({ language: language(await settings.update(changes)) }),
    "app.info": () => ({
      version: app.getVersion(),
      platform: process.platform,
      sqlite: { version: startup.sqliteVersion, fts5: startup.fts5 },
    }),
    "shortcuts.get": async () => ({ remaps: (await vault)?.shortcutRemaps ?? {} }),
    "entry.capture": async ({ text }) => (await requireVault(vault)).capture(text),
  };
  ipcMain.handle(CALL_CHANNEL, (event, method: unknown, input: unknown) =>
    handleCall(handlers, method, input, {
      senderUrl: event.senderFrame?.url,
      origin,
      log,
    }),
  );
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow(mainWindowOptions(preloadPath));
  win.once("ready-to-show", () => win.show());
  void win.loadURL(devUrl === undefined ? APP_ENTRY_URL : `${devUrl}/`);
  return win;
}

/**
 * Closes the vault (watcher and index) before the app exits, so the index is left clean.
 * The windows are already closed by `will-quit`, so the app then exits directly: calling
 * `app.quit()` again from here is sometimes ignored, which left the app running.
 */
function closeOnQuit(vault: Promise<VaultService | undefined>): void {
  let closing = false;
  app.on("will-quit", (event) => {
    event.preventDefault();
    if (closing) return;
    closing = true;
    void vault
      .then((service) => service?.close())
      .catch((error: unknown) => log("closing the vault failed", error))
      .finally(() => app.exit(0));
  });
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
      const vault = openVault();
      serveUi();
      serveApi(startup, vault);
      closeOnQuit(vault);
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
