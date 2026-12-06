// The tray icon (ADR-0029). Its menu comes from tray-menu.ts; this shows it, and builds it
// again when the language, the quick-capture key or the login setting changes. On GNOME the
// icon shows only with an AppIndicator extension; without one, NGZ still runs and the note
// says how to get it back.
import { Menu, nativeImage, Tray } from "electron";
import type { TFunction } from "i18next";
import { trayIconPixels } from "./tray-icon.js";
import { type TrayActions, type TrayState, trayMenu } from "./tray-menu.js";

export class AppTray {
  readonly #tray: Tray;
  readonly #actions: TrayActions;

  constructor(actions: TrayActions) {
    this.#actions = actions;
    this.#tray = new Tray(trayImage());
    // A click opens NGZ on Windows and Linux; macOS opens the menu, as usual there.
    if (process.platform !== "darwin") this.#tray.on("click", () => actions.open());
  }

  update(t: TFunction, state: TrayState): void {
    this.#tray.setToolTip(t("tray.tooltip"));
    this.#tray.setContextMenu(Menu.buildFromTemplate(trayMenu(t, state, this.#actions)));
  }

  destroy(): void {
    this.#tray.destroy();
  }
}

function trayImage(): Electron.NativeImage {
  const mac = process.platform === "darwin";
  const style = mac ? "template" : "colour";
  const image = nativeImage.createEmpty();
  for (const scaleFactor of [1, 2]) {
    const size = 16 * scaleFactor;
    image.addRepresentation({
      scaleFactor,
      width: size,
      height: size,
      buffer: trayIconPixels(size, style),
    });
  }
  if (mac) image.setTemplateImage(true);
  return image;
}
