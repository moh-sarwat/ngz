// What the tray icon's menu holds (ADR-0029): Open, Quick capture, "Start NGZ when I log in"
// and Quit. Built from plain data so it is tested without Electron; app-tray.ts shows it.
import { chordLabels, resolveShortcuts, type ShortcutId } from "@ngz/contracts";
import type { MenuItemConstructorOptions } from "electron";
import type { TFunction } from "i18next";

export interface TrayState {
  /** The quick-capture key as an accelerator, shown beside its item; undefined for none. */
  quickAccelerator: string | undefined;
  /** Whether NGZ starts at login; undefined where it can't be set, which leaves the item out. */
  startAtLogin: boolean | undefined;
}

export interface TrayActions {
  open(): void;
  quick(): void;
  setStartAtLogin(on: boolean): void;
  quit(): void;
}

export function trayMenu(
  t: TFunction,
  state: TrayState,
  actions: TrayActions,
): MenuItemConstructorOptions[] {
  const items: MenuItemConstructorOptions[] = [
    { label: t("tray.open"), click: () => actions.open() },
    {
      label: t("tray.quick"),
      click: () => actions.quick(),
      // Shown beside the item only: the key itself is held by quick-key.ts.
      ...(state.quickAccelerator === undefined
        ? {}
        : { accelerator: state.quickAccelerator, registerAccelerator: false }),
    },
  ];
  if (state.startAtLogin !== undefined) {
    items.push(
      { type: "separator" },
      {
        label: t("tray.startAtLogin"),
        type: "checkbox",
        checked: state.startAtLogin,
        click: (item) => actions.setStartAtLogin(item.checked),
      },
    );
  }
  items.push({ type: "separator" }, { label: t("tray.quit"), click: () => actions.quit() });
  return items;
}

/** An action's key as people read it, with remaps applied: `Ctrl+Alt+N`, or `Cmd+Q` on macOS. */
export function keyText(
  remaps: Readonly<Record<string, string>>,
  id: ShortcutId,
  mac: boolean,
): string | undefined {
  const binding = resolveShortcuts(remaps).bindings.find((b) => b.id === id);
  return binding?.sequence.map((chord) => chordLabels(chord, mac).join("+")).join(" ");
}
