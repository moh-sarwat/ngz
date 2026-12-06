// The quick-capture window (ADR-0029): made the first time it is asked for, then hidden and
// shown again, so the key opens it at once. It shows the same UI as the main window, at
// `#quick`, with the same locked-down settings. Clicking elsewhere hides it and keeps the text.
import { BrowserWindow, screen } from "electron";
import { sendEvent } from "./ipc.js";
import {
  QUICK_WIDTH,
  quickWindowHeight,
  quickWindowOptions,
  quickWindowPosition,
} from "./security.js";

export class QuickWindow {
  readonly #preloadPath: string;
  readonly #url: string;
  readonly #log: (message: string, error: unknown) => void;
  #win: BrowserWindow | undefined;
  #loaded: Promise<void> | undefined;

  constructor(options: {
    preloadPath: string;
    /** The UI's page; `#quick` is added. */
    url: string;
    log: (message: string, error: unknown) => void;
  }) {
    this.#preloadPath = options.preloadPath;
    this.#url = options.url;
    this.#log = options.log;
  }

  /** Shows the window over the screen the pointer is on, with the cursor in its input. */
  async show(): Promise<void> {
    const win = this.#window();
    await this.#loaded;
    if (win.isDestroyed()) return;
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const { x, y } = quickWindowPosition(display.workArea, QUICK_WIDTH);
    win.setPosition(x, y);
    sendEvent(win.webContents, "quick.shown", {});
    win.show();
    win.focus();
  }

  hide(): void {
    this.#win?.hide();
  }

  /** Fits the window's height to its page's content. */
  fit(height: number): void {
    this.#win?.setContentSize(QUICK_WIDTH, quickWindowHeight(height));
  }

  #window(): BrowserWindow {
    if (this.#win !== undefined && !this.#win.isDestroyed()) return this.#win;
    const win = new BrowserWindow(quickWindowOptions(this.#preloadPath));
    win.on("blur", () => win.hide());
    win.on("closed", () => {
      if (this.#win === win) this.#win = undefined;
    });
    this.#win = win;
    this.#loaded = win
      .loadURL(`${this.#url}#quick`)
      .catch((error: unknown) => this.#log("the quick-capture window did not load", error));
    return win;
  }
}
