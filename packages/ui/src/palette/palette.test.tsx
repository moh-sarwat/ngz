// @vitest-environment jsdom
// The command palette (Ctrl/Cmd+K, ADR-0028 §4 and addendum) through the whole App, with a fake
// bridge. Nothing here uses AI, so this is the AI-off path.
import type { ApiEvent, ApiMethod, ProjectListItem, VaultStatus } from "@ngz/contracts";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../api/client.js";
import { App } from "../app.js";
import { ar } from "../i18n/ar.js";
import { en } from "../i18n/en.js";
import { createI18n } from "../i18n/i18n.js";

beforeEach(() => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const OPEN: VaultStatus = { state: "open", path: "/home/u/NGZ", from: "settings" };
const info = { version: "1.2.3", platform: "linux", sqlite: { version: "3.50.0", fts5: true } };

const PROJECTS: ProjectListItem[] = [
  { slug: "atlas", name: "Atlas checkout", aliases: ["الدفع الجديد"], status: "at-risk" },
  { slug: "old", name: "Old work", aliases: [], status: "done", archived: true },
];

type Answers = Partial<Record<ApiMethod, (input: unknown) => Promise<unknown>>>;

function client(over: Answers = {}) {
  const listeners = new Map<ApiEvent, Array<(payload: unknown) => void>>();
  const answers: Answers = {
    "app.info": async () => info,
    "shortcuts.get": async () => ({ remaps: {} }),
    "vault.status": async () => OPEN,
    "entry.preview": async () => ({ people: [], tags: [], hints: [] }),
    "entry.today": async () => ({ groups: [] }),
    "entry.vocabulary": async () => ({ projects: [], types: [], people: [] }),
    "entry.choices": async () => ({ types: [], projects: [] }),
    "vault.counts": async () => ({ inbox: 0, problems: 0 }),
    "project.list": async (input) =>
      (input as { includeArchived?: boolean }).includeArchived === true
        ? { projects: PROJECTS }
        : { projects: PROJECTS.filter((p) => p.archived !== true) },
    "timeline.view": async () => ({ entries: [] }),
    "search.run": async () => ({ entries: [], total: 0, unreadable: 0 }),
    "project.view": async () => ({
      project: { slug: "atlas", name: "Atlas checkout", archived: false },
      status: "unset",
      loops: [],
      nextActions: [],
      decisions: [],
      timeline: [],
    }),
    ...over,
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
  return { api, call };
}

const callsTo = (call: ReturnType<typeof vi.fn>, method: ApiMethod) =>
  call.mock.calls.filter(([m]) => m === method).map(([, input]) => input);

/** Presses a key where focus is, as the user would. */
async function press(code: string, init: { ctrlKey?: boolean; altKey?: boolean } = {}) {
  const key = code.startsWith("Key") ? code.slice(3).toLowerCase() : code;
  fireEvent.keyDown(document.activeElement ?? document.body, { key, code, ...init });
  await act(async () => {});
}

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

/** Ctrl+K, then the palette's box. */
async function openPalette(name: string = en.palette.title) {
  await press("KeyK", { ctrlKey: true });
  return screen.getByRole("dialog", { name });
}

async function type(text: string) {
  fireEvent.change(document.activeElement as HTMLInputElement, { target: { value: text } });
  await act(async () => {});
}

const options = (dialog: HTMLElement) =>
  within(dialog)
    .getAllByRole("option")
    .map((o) => o.textContent ?? "");
const chosen = (dialog: HTMLElement) =>
  within(dialog)
    .getAllByRole("option")
    .find((o) => o.getAttribute("aria-selected") === "true")?.textContent;

describe("the command palette", () => {
  it("opens with Ctrl+K even while typing, on the box, listing commands then every project", async () => {
    const { api, call } = client();
    await showApp(api);
    // The cursor is in the capture input: Ctrl+K still opens it.
    const dialog = await openPalette();
    const input = within(dialog).getByRole("combobox");
    expect(document.activeElement).toBe(input);
    expect(callsTo(call, "project.list")).toContainEqual({ includeArchived: true });

    const rows = options(dialog);
    const go = rows.findIndex((r) => r.startsWith(en.shortcuts.actions.go.timeline));
    const atlas = rows.findIndex((r) => r.startsWith("Atlas checkout"));
    const old = rows.findIndex((r) => r.startsWith("Old work"));
    expect(go).toBeGreaterThanOrEqual(0);
    expect(go).toBeLessThan(atlas);
    expect(atlas).toBeLessThan(old);
    expect(rows[old]).toContain(en.project.archived);
    // Commands show their keys; row actions and the palette itself are not listed.
    expect(rows[go]).toContain("G");
    expect(rows.some((r) => r.startsWith(en.shortcuts.actions.list.resolve))).toBe(false);
    expect(rows.some((r) => r.startsWith(en.shortcuts.actions.palette.open))).toBe(false);
    expect(within(dialog).getByText(en.palette.commands)).toBeTruthy();
    expect(within(dialog).getByText(en.palette.projects)).toBeTruthy();
    // No search row until something is typed.
    expect(rows.some((r) => r.startsWith(en.palette.searchFor))).toBe(false);
  });

  it("runs a command as its keys would, and closes", async () => {
    const { api } = client();
    await showApp(api);
    const dialog = await openPalette();
    await type("timeline");
    expect(chosen(dialog)).toContain(en.shortcuts.actions.go.timeline);
    await press("Enter");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: en.timeline.title })).toBeTruthy();
  });

  it("lists a screen's own commands only on that screen", async () => {
    const { api } = client();
    await showApp(api);
    let rows = options(await openPalette());
    expect(rows.some((r) => r.startsWith(en.shortcuts.actions.timeline.when))).toBe(false);
    // Esc closes the palette, back in the capture input; Esc again leaves it for the keys.
    await press("Escape");
    await press("Escape");
    await press("KeyG");
    await press("KeyT");
    rows = options(await openPalette());
    expect(rows.some((r) => r.startsWith(en.shortcuts.actions.timeline.when))).toBe(true);
  });

  it("opens an archived project, with the arrows and Enter", async () => {
    const { api, call } = client();
    await showApp(api);
    const dialog = await openPalette();
    await type("work");
    expect(options(dialog)).toEqual([
      expect.stringContaining("Old work"),
      expect.stringContaining(`${en.palette.searchFor} work`),
    ]);
    await press("ArrowDown");
    await press("ArrowUp");
    await press("Enter");
    expect(callsTo(call, "project.view")).toEqual([{ slug: "old" }]);
  });

  it("ends with Search entries for … even when a project matches, and opens search with it", async () => {
    const { api, call } = client();
    await showApp(api);
    const dialog = await openPalette();
    await type("atlas");
    const rows = options(dialog);
    expect(rows.at(-1)).toBe(`${en.palette.searchFor} atlas`);
    await press("ArrowUp");
    await press("Enter");
    expect(screen.getByRole("heading", { level: 2, name: en.search.title })).toBeTruthy();
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("atlas");
    expect(callsTo(call, "search.run")).toContainEqual({ query: "atlas" });
  });

  it("New project opens the picker on its form", async () => {
    const { api } = client();
    await showApp(api);
    const dialog = await openPalette();
    await type(en.project.picker.add);
    fireEvent.click(within(dialog).getByRole("option", { name: /^New project/ }));
    await act(async () => {});
    const picker = screen.getByRole("dialog", { name: en.project.picker.title });
    expect(within(picker).getByLabelText(en.project.form.name)).toBeTruthy();
  });

  it("Esc closes it and puts the cursor back; Ctrl+K again closes it too", async () => {
    const { api } = client();
    await showApp(api);
    const input = screen.getByLabelText(en.capture.label);
    expect(document.activeElement).toBe(input);
    await openPalette();
    await press("Escape");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(input);
    await openPalette();
    await press("KeyK", { ctrlKey: true });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(input);
  });

  it("puts the cursor back after a command that doesn't move it", async () => {
    const { api } = client();
    await showApp(api);
    const input = screen.getByLabelText(en.capture.label);
    await openPalette();
    await type("undo");
    await press("Enter");
    expect(screen.queryByRole("dialog", { name: en.palette.title })).toBeNull();
    expect(document.activeElement).toBe(input);
  });

  it("lists Go to a project when opened over the g p picker, and closes the picker", async () => {
    const { api } = client();
    await showApp(api);
    await press("Escape");
    await press("KeyG");
    await press("KeyP");
    expect(screen.getByRole("dialog", { name: en.project.picker.title })).toBeTruthy();
    const dialog = await openPalette();
    expect(screen.queryByRole("dialog", { name: en.project.picker.title })).toBeNull();
    expect(options(dialog).some((r) => r.startsWith(en.shortcuts.actions.go.project))).toBe(true);
  });

  it("waits while the new-project form is open, so what was typed is kept", async () => {
    const { api } = client();
    await showApp(api);
    await press("Escape");
    await press("KeyG");
    await press("KeyP");
    await press("Enter", { altKey: true });
    const picker = screen.getByRole("dialog", { name: en.project.picker.title });
    const name = within(picker).getByLabelText(en.project.form.name) as HTMLInputElement;
    fireEvent.change(name, { target: { value: "Harbor rebuild" } });
    await act(async () => {});
    await press("KeyK", { ctrlKey: true });
    expect(screen.queryByRole("dialog", { name: en.palette.title })).toBeNull();
    expect((screen.getByLabelText(en.project.form.name) as HTMLInputElement).value).toBe(
      "Harbor rebuild",
    );
  });

  it("waits while the status box is open, and opens once Esc has closed it", async () => {
    const { api } = client();
    await showApp(api);
    let dialog = await openPalette();
    await type("Atlas");
    await press("Enter");
    await screen.findByRole("heading", { name: /Atlas checkout/ });
    await press("KeyS");
    expect(document.querySelector(".entry-panel")).not.toBeNull();
    await press("KeyK", { ctrlKey: true });
    expect(screen.queryByRole("dialog", { name: en.palette.title })).toBeNull();
    await press("Escape");
    expect(document.querySelector(".entry-panel")).toBeNull();
    dialog = await openPalette();
    expect(dialog).toBeTruthy();
  });

  it("says when the projects can't be listed, and still offers the commands", async () => {
    const { api } = client({ "project.list": () => Promise.reject(new Error("busy")) });
    await showApp(api);
    const dialog = await openPalette();
    expect(within(dialog).getByText(en.palette.projectsFailed)).toBeTruthy();
    expect(within(dialog).getByRole("alert").textContent).toContain("API_FAILED");
    expect(options(dialog).some((r) => r.startsWith(en.shortcuts.actions.go.timeline))).toBe(true);
  });

  it("has a button in the top bar with its keys", async () => {
    const { api } = client();
    await showApp(api);
    const button = within(screen.getByRole("navigation")).getByRole("button", {
      name: /Commands/,
    });
    expect(button.textContent).toContain("Ctrl");
    fireEvent.click(button);
    expect(screen.getByRole("dialog", { name: en.palette.title })).toBeTruthy();
  });

  it("speaks Arabic, its rows reading with their own direction", async () => {
    const { api } = client();
    await showApp(api, "ar");
    const dialog = await openPalette(ar.palette.title);
    await type("الدَّفع");
    const rows = options(dialog);
    expect(rows[0]).toContain("Atlas checkout");
    expect(rows.at(-1)).toContain(ar.palette.searchFor);
    expect(within(dialog).getByText(ar.palette.projects)).toBeTruthy();
  });
});
