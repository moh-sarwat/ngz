// @vitest-environment jsdom
// Git backup in the app (ADR-0032, M1.13b) through the whole App, with a fake bridge: the
// backup key and its palette command, the line they leave, and the top bar's warning while
// commits are failing. The main process's own tests run real Git. Nothing here uses AI, so
// this is the AI-off path.
import {
  type ApiEvent,
  type ApiMethod,
  type BackupStatus,
  NgzError,
  type VaultStatus,
} from "@ngz/contracts";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../api/client.js";
import { App } from "../app.js";
import { ar } from "../i18n/ar.js";
import { en } from "../i18n/en.js";
import { createI18n } from "../i18n/i18n.js";
import { TOAST_MS } from "../lists/undo.js";

beforeEach(() => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const OPEN: VaultStatus = { state: "open", path: "/home/u/NGZ", from: "settings" };
const info = { version: "1.2.3", platform: "linux", sqlite: { version: "3.50.0", fts5: true } };
const AT = "2026-12-06T20:00:00.000Z";

/**
 * A fake bridge with backup in `start`. `set` answers `backup.set`; by default it switches as
 * asked and tells the windows, as the main process does.
 */
function client(
  start: BackupStatus = { state: "off" },
  set?: (on: boolean) => Promise<BackupStatus>,
) {
  const listeners = new Map<ApiEvent, Array<(payload: unknown) => void>>();
  const emitNow = (event: ApiEvent, payload: unknown) => {
    for (const l of listeners.get(event) ?? []) l(payload);
  };
  const answers: Partial<Record<ApiMethod, (input: unknown) => Promise<unknown>>> = {
    "app.info": async () => info,
    "shortcuts.get": async () => ({ remaps: {} }),
    "vault.status": async () => OPEN,
    "vault.counts": async () => ({ inbox: 0, problems: 0 }),
    "entry.preview": async () => ({ people: [], tags: [], hints: [] }),
    "entry.today": async () => ({ groups: [] }),
    "entry.vocabulary": async () => ({ projects: [], types: [], people: [] }),
    "project.list": async () => ({ projects: [] }),
    "backup.status": async () => start,
    "backup.set": async (input) => {
      const { on } = input as { on: boolean };
      if (set !== undefined) return set(on);
      const status: BackupStatus = on ? { state: "on" } : { state: "off" };
      emitNow("backup.changed", status);
      return status;
    },
  };
  const call = vi.fn((method: ApiMethod, input: unknown) => {
    const a = answers[method];
    return a === undefined ? Promise.reject(new Error(`no answer for ${method}`)) : a(input);
  });
  const api = {
    call,
    on: vi.fn((event: ApiEvent, listener: (payload: unknown) => void) => {
      listeners.set(event, [...(listeners.get(event) ?? []), listener]);
      return () => {
        listeners.set(
          event,
          (listeners.get(event) ?? []).filter((l) => l !== listener),
        );
      };
    }),
  } as unknown as ApiClient;
  const emit = async (event: ApiEvent, payload: unknown) => {
    emitNow(event, payload);
    await act(async () => {});
  };
  const sets = () => call.mock.calls.filter(([m]) => m === "backup.set").map(([, i]) => i);
  return { api, emit, sets };
}

/** Presses a key where focus is, as the user would. */
async function press(code: string, init: { ctrlKey?: boolean; shiftKey?: boolean } = {}) {
  const key = code.startsWith("Key") ? code.slice(3).toLowerCase() : code;
  fireEvent.keyDown(document.activeElement ?? document.body, { key, code, ...init });
  await act(async () => {});
}

const backupKey = () => press("KeyB", { ctrlKey: true, shiftKey: true });

async function showApp(api: ApiClient, language: "en" | "ar" = "en") {
  const i18n = createI18n(language, document);
  render(
    <I18nextProvider i18n={i18n}>
      <App api={api} mac={false} />
    </I18nextProvider>,
  );
  const strings = language === "ar" ? ar : en;
  await screen.findByLabelText(strings.capture.label);
  await act(async () => {});
}

const notice = () => document.querySelector(".backup-notice")?.textContent ?? "";
const failing = () => document.querySelector<HTMLElement>(".backup-failing");

describe("the backup key", () => {
  it("turns backup on, even from the capture input, and says so for a while", async () => {
    const { api, sets } = client();
    await showApp(api);
    // The cursor is in the capture input: a key with Ctrl still works there.
    expect(document.activeElement?.tagName).toBe("TEXTAREA");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await backupKey();
    expect(sets()).toEqual([{ on: true }]);
    expect(notice()).toBe(en.backup.on);
    await act(async () => {
      vi.advanceTimersByTime(TOAST_MS + 10);
    });
    expect(notice()).toBe("");
  });

  it("turns it off when it is on, saying the history stays", async () => {
    const { api, sets } = client({ state: "on", lastCommit: AT });
    await showApp(api);
    await backupKey();
    expect(sets()).toEqual([{ on: false }]);
    expect(notice()).toBe(en.backup.off);
  });

  it("follows the tray: after the tray turned it on, the key turns it off", async () => {
    const { api, emit, sets } = client();
    await showApp(api);
    await emit("backup.changed", { state: "on" });
    await backupKey();
    expect(sets()).toEqual([{ on: false }]);
  });

  it("says it is turning on while Git sets up, and ignores a second press meanwhile", async () => {
    let finish: (s: BackupStatus) => void = () => {};
    const { api, sets } = client({ state: "off" }, () => new Promise((r) => (finish = r)));
    await showApp(api);
    await backupKey();
    expect(notice()).toBe(en.backup.turningOn);
    await backupKey();
    expect(sets()).toEqual([{ on: true }]);
    await act(async () => finish({ state: "on" }));
    expect(notice()).toBe(en.backup.on);
  });

  it("explains why it couldn't turn on, and the line stays until backup is on", async () => {
    const { api, emit } = client({ state: "off" }, async () => {
      throw new NgzError("GIT_NOT_FOUND", "git is not installed or not on the PATH");
    });
    await showApp(api);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await backupKey();
    expect(notice()).toContain(en.backup.failedTitle);
    expect(notice()).toContain(en.backup.failed.GIT_NOT_FOUND);
    expect(document.querySelector(".backup-notice .error-code")?.textContent).toBe("GIT_NOT_FOUND");
    // Not Git's words: Git didn't run.
    expect(document.querySelector(".backup-notice .git-words")).toBeNull();
    await act(async () => {
      vi.advanceTimersByTime(TOAST_MS * 3);
    });
    expect(notice()).toContain(en.backup.failedTitle);

    await emit("backup.changed", { state: "on" });
    expect(notice()).toBe("");
  });

  it("gives Git's own words when Git failed, left to right", async () => {
    const { api } = client({ state: "off" }, async () => {
      throw new NgzError("GIT_FAILED", "git commit failed: fatal: unable to write new index file");
    });
    await showApp(api, "ar");
    await backupKey();
    expect(notice()).toContain(ar.backup.failed.GIT_FAILED);
    const words = document.querySelector(".backup-notice .git-words");
    expect(words?.textContent).toBe("git commit failed: fatal: unable to write new index file");
    expect(words?.getAttribute("dir")).toBe("ltr");
  });

  it("is in the palette with its keys, and runs from there", async () => {
    const { api, sets } = client();
    await showApp(api);
    await press("KeyK", { ctrlKey: true });
    const row = screen.getByRole("option", { name: /Turn Git backup on or off/ });
    expect(row.textContent).toContain("Ctrl");
    expect(row.textContent).toContain("B");
    fireEvent.click(row);
    await act(async () => {});
    expect(sets()).toEqual([{ on: true }]);
    expect(notice()).toBe(en.backup.on);
  });
});

describe("the failing warning", () => {
  const failure = {
    code: "GIT_FAILED" as const,
    message: "git commit failed: fatal: Unable to create '.git/index.lock': File exists.",
    at: AT,
  };

  it("shows only while commits are failing, with Git's words and the key to stop", async () => {
    const { api, emit } = client({ state: "on" });
    await showApp(api);
    expect(failing()).toBeNull();

    await emit("backup.changed", { state: "on", failure });
    const warning = failing();
    expect(warning?.textContent).toContain(en.backup.failing);
    expect(warning?.querySelector(".git-words")?.textContent).toBe(failure.message);
    expect(warning?.textContent).toContain(en.backup.turnOff);
    expect(warning?.querySelector("kbd")).not.toBeNull();

    await emit("backup.changed", { state: "on", lastCommit: AT });
    expect(failing()).toBeNull();
  });

  it("shows when the app opens on a backup that is already failing, in Arabic", async () => {
    const { api } = client({ state: "on", failure });
    await showApp(api, "ar");
    expect(failing()?.textContent).toContain(ar.backup.failing);
    expect(failing()?.querySelector(".error-code")?.textContent).toBe("GIT_FAILED");
  });

  it("goes when backup is turned off", async () => {
    const { api } = client({ state: "on", failure });
    await showApp(api);
    await backupKey();
    expect(failing()).toBeNull();
    expect(notice()).toBe(en.backup.off);
  });
});
