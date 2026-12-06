// The Electron main process: one hardened window showing the UI from packages/ui.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  type ApiEvent,
  type ApiEventPayload,
  type AppSettingsFile,
  CALL_CHANNEL,
  NgzError,
  resolveShortcuts,
  type UiLanguage,
} from "@ngz/contracts";
import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  protocol,
  session,
  shell,
} from "electron";
import { toAccelerator } from "./accelerator.js";
import { contentType, resolveAppFile } from "./app-protocol.js";
import { AppSettingsStore, resolveLanguage } from "./app-settings.js";
import { AppTray } from "./app-tray.js";
import { BackupSwitch } from "./backup-switch.js";
import { closeNoteOnce } from "./close-note.js";
import { GitBackup } from "./git-backup.js";
import { type ApiHandlers, handleCall, sendEvent } from "./ipc.js";
import {
  type LaunchData,
  secondLaunchWantsCapture,
  wantsCapture,
  writeLaunchNote,
} from "./launch-note.js";
import { type LaunchCommand, type LoginItem, loginItem, startedAtLogin } from "./login-item.js";
import { mainText } from "./main-i18n.js";
import { QuickKey } from "./quick-key.js";
import { QuickWindow } from "./quick-window.js";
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
import { keyText } from "./tray-menu.js";
import { VaultService } from "./vault-service.js";
import { VaultSession } from "./vault-session.js";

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

function sendToWindows<E extends ApiEvent>(event: E, payload: ApiEventPayload<E>): void {
  for (const win of BrowserWindow.getAllWindows()) sendEvent(win.webContents, event, payload);
}

/** Shows the system folder dialog over the app's window; undefined when cancelled. */
async function pickFolder(title: string): Promise<string | undefined> {
  const options: Electron.OpenDialogOptions = {
    title,
    properties: ["openDirectory", "createDirectory", "promptToCreate"],
  };
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
  const picked =
    win === undefined
      ? await dialog.showOpenDialog(options)
      : await dialog.showOpenDialog(win, options);
  return picked.canceled ? undefined : picked.filePaths[0];
}

/**
 * The app's vault (ADR-0022): NGZ_VAULT if set (for tests and review, not remembered), else
 * the one saved in the app's settings, else none until the first-run screen opens one.
 */
function startVaultSession(
  settings: AppSettingsStore,
  backup: BackupSwitch,
  onRemapsChanged: (session: VaultSession<VaultService>) => void,
): VaultSession<VaultService> {
  const session: VaultSession<VaultService> = new VaultSession<VaultService>({
    settings,
    envVault: process.env.NGZ_VAULT,
    pickFolder,
    openVault: (vault) =>
      VaultService.open({
        vault,
        onChanged: (paths) => {
          if (paths.includes("ngz.yaml")) onRemapsChanged(session);
          backup.changed();
          sendToWindows("vault.changed", { paths });
        },
        log,
      }),
    onStatus: (status) => {
      void backup.vaultOpened(status.state === "open" ? status.path : undefined);
      onRemapsChanged(session);
      sendToWindows("vault.switched", status);
    },
    log,
  });
  void session.start();
  return session;
}

/**
 * Git backup of the open vault (ADR-0032). Its status goes to the windows and the tray; a
 * failed commit is in the status, never in the way of a save.
 */
function startBackup(settings: AppSettingsStore, onStatus: () => void): BackupSwitch {
  return new BackupSwitch({
    settings,
    make: (vault, report) => new GitBackup({ vault, onStatus: report, log }),
    onStatus: (status) => {
      sendToWindows("backup.changed", status);
      onStatus();
    },
    log,
  });
}

/** Says why Git backup couldn't turn on, from the tray, where there is no page to say it. */
async function showBackupFailed(settings: AppSettingsStore, error: unknown): Promise<void> {
  const t = mainText(language(await settings.read()));
  const code = error instanceof NgzError ? error.code : undefined;
  const known = code === "GIT_NOT_FOUND" || code === "GIT_NESTED_REPO" || code === "GIT_FAILED";
  await dialog.showMessageBox({
    type: "warning",
    title: t("backupFailed.title"),
    message: t(`backupFailed.${known ? code : "other"}`),
    // Git's own words, which say what to fix.
    detail: code === "GIT_FAILED" && error instanceof Error ? error.message : "",
    buttons: [t("backupFailed.ok")],
  });
}

/** The UI's language. NGZ_LANGUAGE (en or ar) starts the app in it, for tests and review. */
function language(saved: AppSettingsFile): UiLanguage {
  return resolveLanguage(
    process.env.NGZ_LANGUAGE,
    saved.language,
    app.getPreferredSystemLanguages(),
  );
}

/** Answers the UI's calls. Each call is checked by handleCall before its handler runs. */
function serveApi(
  startup: StartupReport,
  settings: AppSettingsStore,
  vault: VaultSession<VaultService>,
  backup: BackupSwitch,
  quick: { key: QuickKey; window: QuickWindow },
  onLanguageChanged: () => void,
): void {
  const handlers: ApiHandlers = {
    "settings.get": async () => ({ language: language(await settings.read()) }),
    "settings.set": async (changes) => {
      const saved = language(await settings.update(changes));
      // The tray speaks the UI's language.
      onLanguageChanged();
      return { language: saved };
    },
    "app.quit": () => {
      app.quit();
      return {};
    },
    "app.info": () => ({
      version: app.getVersion(),
      platform: process.platform,
      sqlite: { version: startup.sqliteVersion, fts5: startup.fts5 },
    }),
    "shortcuts.get": async () => {
      await vault.status();
      const remaps = vault.openNow?.shortcutRemaps ?? {};
      return { remaps, quickCapture: quick.key.sync(remaps) };
    },
    "backup.status": async () => {
      await vault.status();
      return backup.status();
    },
    "backup.set": async ({ on }) => {
      await vault.vault();
      return backup.set(on);
    },
    "quick.close": () => {
      quick.window.hide();
      return {};
    },
    "quick.fit": ({ height }) => {
      quick.window.fit(height);
      return {};
    },
    "vault.status": () => vault.status(),
    "vault.open": ({ dialogTitle }) => vault.open(dialogTitle),
    "vault.create": ({ folder, dialogTitle }) => vault.create(folder, dialogTitle),
    "project.add": async (input) => (await vault.vault()).addProject(input),
    "project.list": async (input) => (await vault.vault()).projectList(input),
    "project.view": async ({ slug }) => (await vault.vault()).projectView(slug),
    "timeline.view": async () => (await vault.vault()).timelineView(),
    "search.run": async ({ query }) => (await vault.vault()).search(query),
    "vault.counts": async () => (await vault.vault()).counts(),
    "inbox.view": async () => (await vault.vault()).inboxView(),
    "problems.list": async () => (await vault.vault()).problemsList(),
    "problems.reveal": async ({ path }) => {
      shell.showItemInFolder(await (await vault.vault()).revealTarget(path));
      return {};
    },
    "project.setStatus": async (input) => (await vault.vault()).setStatus(input),
    "project.rename": async (input) => (await vault.vault()).renameProject(input),
    "entry.capture": async ({ text }) => (await vault.vault()).capture(text),
    "entry.preview": async ({ text }) => (await vault.vault()).preview(text),
    "entry.today": async () => (await vault.vault()).today(),
    "entry.latest": async () => (await vault.vault()).latest(),
    "entry.read": async ({ path }) => (await vault.vault()).read(path),
    "entry.update": async (input) => (await vault.vault()).update(input),
    "entry.choices": async () => (await vault.vault()).choices(),
    "entry.vocabulary": async () => (await vault.vault()).vocabulary(),
    "entry.readDate": async (input) => (await vault.vault()).readDate(input),
    "entry.change": async (input) => (await vault.vault()).change(input),
    "entry.resolve": async (input) => (await vault.vault()).resolve(input),
    "entry.trash": async ({ path }) => (await vault.vault()).trash(path),
    "entry.undo": async () => (await vault.vault()).undo(),
  };
  ipcMain.handle(CALL_CHANNEL, (event, method: unknown, input: unknown) =>
    handleCall(handlers, method, input, {
      senderUrl: event.senderFrame?.url,
      origin,
      log,
    }),
  );
}

const pageUrl = devUrl === undefined ? APP_ENTRY_URL : `${devUrl}/`;
let mainWindow: BrowserWindow | undefined;
/** Set once NGZ is quitting, so the windows closing then are not taken for the user's close. */
let quitting = false;
/** Runs when the user closes the main window: the note, the first time. Set at start. */
let afterMainWindowClosed = (): void => {};

/** Shows the main window, making it if it was closed. */
function showMainWindow(): void {
  if (mainWindow !== undefined) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    return;
  }
  const win = new BrowserWindow(mainWindowOptions(preloadPath));
  mainWindow = win;
  win.once("ready-to-show", () => win.show());
  // Closing the window keeps NGZ running in the tray (ADR-0029), so the key still works.
  win.on("closed", () => {
    mainWindow = undefined;
    if (!quitting) afterMainWindowClosed();
  });
  void win.loadURL(pageUrl);
}

/**
 * The quick-capture key and window (ADR-0029). With no vault open there is nowhere to save,
 * so the key shows the main window, where the first run opens one.
 */
function startQuickCapture(vault: () => VaultSession<VaultService>): {
  key: QuickKey;
  window: QuickWindow;
  open: () => void;
} {
  const quickWindow = new QuickWindow({ preloadPath, url: pageUrl, log });
  const open = () => {
    if (vault().openNow === undefined) showMainWindow();
    else void quickWindow.show().catch((error: unknown) => log("quick capture failed", error));
  };
  const key = new QuickKey({ keys: globalShortcut, action: open, log });
  app.on("will-quit", () => key.release());
  return { key, window: quickWindow, open };
}

/** How to start this NGZ again: for the login item and for `ngz capture`'s note. */
function launchCommand(): LaunchCommand {
  return {
    // An AppImage runs from a folder that changes each time; APPIMAGE is the file itself.
    exec: process.env.APPIMAGE ?? process.execPath,
    // Unpackaged, Electron needs the app's folder to know what to run.
    args: app.isPackaged ? [] : [app.getAppPath()],
  };
}

/** Whether NGZ starts at login (ADR-0029): set by the system, so nothing is kept here. */
function startLoginItem(): LoginItem {
  return loginItem({
    platform: process.platform,
    system: app,
    command: launchCommand(),
    autostartDir: join(app.getPath("appData"), "autostart"),
  });
}

/**
 * `ngz capture` (ADR-0031): leaves a note saying where NGZ runs from, so the command can start
 * it. A failure is logged: NGZ works without it, and the command says to open NGZ once.
 */
function leaveLaunchNote(): void {
  void writeLaunchNote(app.getPath("userData"), launchCommand()).catch((error: unknown) =>
    log("writing the launch note failed", error),
  );
}

/** Opens quick capture once the vault NGZ opens at start is ready, for `--capture`. */
let captureFromLaunch: (() => void) | undefined;

/**
 * The tray icon and its menu (ADR-0029). `refresh` builds the menu again, for a new language,
 * quick-capture key or login setting. Where the system has no tray, NGZ runs on without one.
 */
function startTray(options: {
  settings: AppSettingsStore;
  vault: () => VaultSession<VaultService>;
  backup: BackupSwitch;
  openQuick: () => void;
  login: LoginItem;
}): { refresh: () => void } {
  const { settings, vault, backup, login } = options;
  let tray: AppTray | undefined;
  const update = async () => {
    if (tray === undefined) return;
    const remaps = vault().openNow?.shortcutRemaps ?? {};
    const quickKey = resolveShortcuts(remaps).bindings.find((b) => b.id === "capture.quick");
    tray.update(mainText(language(await settings.read())), {
      quickAccelerator: quickKey === undefined ? undefined : toAccelerator(quickKey.sequence),
      startAtLogin: login.supported ? await login.isOn() : undefined,
      gitBackup: vault().openNow === undefined ? undefined : backup.status().state === "on",
    });
  };
  const refresh = () => {
    void update().catch((error: unknown) => log("the tray menu could not be updated", error));
  };
  try {
    tray = new AppTray({
      open: showMainWindow,
      quick: options.openQuick,
      setStartAtLogin: (on) => {
        void login
          .set(on)
          .catch((error: unknown) => log("could not change starting at login", error))
          .finally(refresh);
      },
      setGitBackup: (on) => {
        void backup
          .set(on)
          .catch((error: unknown) => {
            log("could not change git backup", error);
            return showBackupFailed(settings, error);
          })
          .catch((error: unknown) => log("the git backup note could not be shown", error))
          .finally(refresh);
      },
      quit: () => app.quit(),
    });
  } catch (error) {
    log("the tray icon could not be shown", error);
  }
  refresh();
  return { refresh };
}

/** The note shown the first time the main window is closed (ADR-0029). */
function noteOnClose(settings: AppSettingsStore, vault: () => VaultSession<VaultService>): void {
  const mac = process.platform === "darwin";
  void (async () => {
    const remaps = vault().openNow?.shortcutRemaps ?? {};
    const choice = await closeNoteOnce({
      settings,
      dialog: {
        show: async (options) =>
          (await dialog.showMessageBox({ type: "info", ...options })).response,
      },
      t: mainText(language(await settings.read())),
      quickKey: keyText(remaps, "capture.quick", mac) ?? "",
      quitKey: keyText(remaps, "app.quit", mac) ?? "",
      log,
    });
    if (choice === "quit") app.quit();
  })().catch((error: unknown) => log("the close note could not be shown", error));
}

/**
 * Closes the vault (watcher and index) before the app exits, so the index is left clean.
 * The windows are already closed by `will-quit`, so the app then exits directly: calling
 * `app.quit()` again from here is sometimes ignored, which left the app running.
 */
function closeOnQuit(vault: VaultSession<VaultService>, backup: BackupSwitch): void {
  let closing = false;
  app.on("will-quit", (event) => {
    event.preventDefault();
    if (closing) return;
    closing = true;
    // A backup commit that was waiting runs first, for at most a few seconds (ADR-0032).
    void backup
      .close()
      .then(() => vault.close())
      .catch((error: unknown) => log("closing the vault failed", error))
      .finally(() => app.exit(0));
  });
}

const launchData: LaunchData = { capture: wantsCapture(process.argv) };
if (!app.requestSingleInstanceLock(launchData)) {
  app.quit();
} else {
  // A second launch hands over to this one: `ngz capture` opens quick capture, else the window.
  app.on("second-instance", (_event, argv, _cwd, data) => {
    if (captureFromLaunch !== undefined && secondLaunchWantsCapture(argv, data)) {
      captureFromLaunch();
    } else {
      showMainWindow();
    }
  });

  // NGZ keeps running in the tray with no window open (ADR-0029); it quits from the tray menu,
  // `Mod+Q` or the close note.
  app.on("window-all-closed", () => {});
  app.on("before-quit", () => {
    quitting = true;
  });

  app
    .whenReady()
    .then(() => {
      const startup = checkSqlite();
      globalThis.ngzStartupReport = startup;
      const settings = new AppSettingsStore(join(app.getPath("userData"), "settings.json"), log);
      const quick = startQuickCapture(() => vault);
      let tray: { refresh: () => void } | undefined;
      const backup = startBackup(settings, () => tray?.refresh());
      const vault = startVaultSession(settings, backup, (session) => {
        quick.key.sync(session.openNow?.shortcutRemaps ?? {});
        tray?.refresh();
      });
      tray = startTray({
        settings,
        vault: () => vault,
        backup,
        openQuick: quick.open,
        login: startLoginItem(),
      });
      quick.key.sync({});
      afterMainWindowClosed = () => noteOnClose(settings, () => vault);
      serveUi();
      serveApi(startup, settings, vault, backup, quick, () => tray?.refresh());
      closeOnQuit(vault, backup);
      lockDownSession();
      // Started at login, NGZ waits in the tray with no window.
      const atLogin = startedAtLogin(
        process.argv,
        process.platform,
        () => app.getLoginItemSettings().wasOpenedAtLogin,
      );
      // The vault opens in the background; quick capture waits for it, so it has somewhere to save.
      captureFromLaunch = () => void vault.status().then(quick.open);
      if (launchData.capture) captureFromLaunch();
      else if (!atLogin) showMainWindow();
      leaveLaunchNote();
      app.on("activate", () => {
        if (mainWindow === undefined) showMainWindow();
      });
    })
    .catch((error: unknown) => {
      const detail = error instanceof Error ? error.message : String(error);
      dialog.showErrorBox("NGZ could not start", detail);
      app.exit(1);
    });
}
