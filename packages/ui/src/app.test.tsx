// @vitest-environment jsdom
import { type ApiEvent, type ApiMethod, NgzError } from "@ngz/contracts";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApiClient } from "./api/client.js";
import { App } from "./app.js";
import { ar } from "./i18n/ar.js";
import { en } from "./i18n/en.js";
import { createI18n } from "./i18n/i18n.js";

afterEach(cleanup);

type Answers = Partial<Record<ApiMethod, (input: unknown) => Promise<unknown>>>;

const info = { version: "1.2.3", platform: "linux", sqlite: { version: "3.50.0", fts5: true } };

/** A bridge that answers each call from `answers`; `emit` sends an event to the page. */
function client(answers: Answers) {
  const listeners = new Map<ApiEvent, Array<(payload: unknown) => void>>();
  const call = vi.fn((method: ApiMethod, input: unknown) => {
    const answer = answers[method];
    return answer === undefined
      ? Promise.reject(new Error(`no answer for ${method}`))
      : answer(input);
  });
  const api = {
    call,
    on: vi.fn((event: ApiEvent, listener: (payload: unknown) => void) => {
      listeners.set(event, [...(listeners.get(event) ?? []), listener]);
      return () => {};
    }),
  } as unknown as ApiClient;
  const emit = (event: ApiEvent, payload: unknown) => {
    for (const l of listeners.get(event) ?? []) l(payload);
  };
  return { api, call, emit };
}

const working = (more: Answers = {}) =>
  client({
    "app.info": async () => info,
    "shortcuts.get": async () => ({ remaps: {} }),
    "vault.status": async () => ({ state: "open", path: "/v", from: "env" }),
    ...more,
  });

const failing = () =>
  client({
    "app.info": () => Promise.reject(new NgzError("API_OUTPUT_INVALID", "bad")),
    "shortcuts.get": async () => ({ remaps: {} }),
    "vault.status": async () => ({ state: "open", path: "/v", from: "env" }),
  });

function show(language: "en" | "ar", api: ApiClient | undefined) {
  const i18n = createI18n(language, document);
  render(
    <I18nextProvider i18n={i18n}>
      <App api={api} mac={false} />
    </I18nextProvider>,
  );
  return i18n;
}

describe("App", () => {
  it("shows the version from the bridge", async () => {
    show("en", working().api);
    expect(await screen.findByText("1.2.3")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    ["en", en],
    ["ar", ar],
  ] as const)("explains a failed call in %s, with the code kept left to right", async (lng, s) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    show(lng, failing().api);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(`${s.appInfo.failed} API_OUTPUT_INVALID`);
    expect(alert.querySelector("bdi")?.textContent).toBe("API_OUTPUT_INVALID");
    expect(document.documentElement.dir).toBe(lng === "ar" ? "rtl" : "ltr");
  });

  it("says the bridge is missing, in Arabic", async () => {
    show("ar", undefined);
    expect((await screen.findByRole("alert")).textContent).toBe(ar.appInfo.noBridge);
  });
});

describe("App shortcuts", () => {
  it("switches the language with Ctrl+Shift+L, also with an Arabic layout", async () => {
    const { api, call } = working({ "settings.set": async (input) => input });
    const i18n = show("en", api);
    await screen.findByText("1.2.3");
    // On an Arabic layout this key types "م"; only its position (KeyL) matters.
    fireEvent.keyDown(window, { code: "KeyL", key: "م", ctrlKey: true, shiftKey: true });
    await waitFor(() => expect(i18n.language).toBe("ar"));
    expect(call).toHaveBeenCalledWith("settings.set", { language: "ar" });
    expect(document.documentElement.dir).toBe("rtl");
  });

  it("leaves other keys alone", async () => {
    const { api, call } = working();
    show("en", api);
    await screen.findByText("1.2.3");
    const event = new KeyboardEvent("keydown", { code: "KeyL", key: "l", cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(call).not.toHaveBeenCalledWith("settings.set", expect.anything());
  });

  it.each([
    ["en", en],
    ["ar", ar],
  ] as const)("lists remaps it could not use, in %s", async (lng, s) => {
    const { api } = working({
      "shortcuts.get": async () => ({ remaps: { "go.nowhere": "G N", "search.open": "N" } }),
    });
    show(lng, api);
    const box = await screen.findByRole("status");
    expect(box.textContent).toContain(s.shortcuts.warnings.title);
    const items = [...box.querySelectorAll("li")].map((li) => li.textContent);
    expect(items).toEqual([
      `go.nowhere: G N ${s.shortcuts.warnings.UNKNOWN_ACTION}`,
      `search.open: N ${s.shortcuts.warnings.KEYS_TAKEN} input.focus`,
    ]);
  });

  // `?` is Shift and the / key. On an Arabic layout that key types "؟"; only its position counts.
  const pressQuestionMark = () =>
    fireEvent.keyDown(window, { code: "Slash", key: "؟", shiftKey: true });

  it.each([
    ["en", en],
    ["ar", ar],
  ] as const)("opens the cheat sheet with ?, in %s", async (lng, s) => {
    show(lng, working().api);
    await screen.findByText("1.2.3");
    expect(screen.queryByRole("dialog")).toBeNull();
    pressQuestionMark();
    const sheet = await screen.findByRole("dialog", { name: s.shortcuts.sheet.title });
    expect(sheet.textContent).toContain(s.shortcuts.actions.go.project);
    expect(sheet.textContent).toContain(s.shortcuts.where.input);
    // Keys keep their English names, read left to right, in both languages.
    const row = [...sheet.querySelectorAll(".sheet-row")].find((r) =>
      r.textContent?.includes(s.shortcuts.actions.language.switch),
    );
    expect([...(row?.querySelectorAll("kbd") ?? [])].map((k) => k.textContent)).toEqual([
      "Ctrl",
      "Shift",
      "L",
    ]);
    expect(row?.querySelector(".chord")?.getAttribute("dir")).toBe("ltr");
    // Focus moves into the sheet, and the page behind can't be reached.
    expect(document.activeElement?.textContent).toContain(s.shortcuts.sheet.close);
    expect(document.querySelector("main")?.hasAttribute("inert")).toBe(true);
  });

  it("closes the cheat sheet with Esc, with ? again, and with the Close button", async () => {
    show("en", working().api);
    await screen.findByText("1.2.3");
    pressQuestionMark();
    await screen.findByRole("dialog");
    fireEvent.keyDown(document.activeElement ?? window, { code: "Escape", key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.querySelector("main")?.hasAttribute("inert")).toBe(false);
    pressQuestionMark();
    await screen.findByRole("dialog");
    pressQuestionMark();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    pressQuestionMark();
    fireEvent.click(await screen.findByRole("button", { name: /Close/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows Cmd on a Mac", async () => {
    const i18n = createI18n("en", document);
    render(
      <I18nextProvider i18n={i18n}>
        <App api={working().api} mac={true} />
      </I18nextProvider>,
    );
    await screen.findByText("1.2.3");
    pressQuestionMark();
    const sheet = await screen.findByRole("dialog");
    const row = [...sheet.querySelectorAll(".sheet-row")].find((r) =>
      r.textContent?.includes(en.shortcuts.actions.palette.open),
    );
    expect(row?.querySelector(".chord")?.textContent).toBe("Cmd+K");
  });

  it("shows keys changed in ngz.yaml, and opens with a remapped key", async () => {
    const { api } = working({
      "shortcuts.get": async () => ({ remaps: { "help.shortcuts": "F1", "go.project": "G O" } }),
    });
    show("en", api);
    await screen.findByText("1.2.3");
    await waitFor(() => expect(screen.getByText("F1")).toBeTruthy()); // the hint uses the new key
    pressQuestionMark();
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(window, { code: "F1", key: "F1" });
    const sheet = await screen.findByRole("dialog");
    const row = [...sheet.querySelectorAll(".sheet-row")].find((r) =>
      r.textContent?.includes(en.shortcuts.actions.go.project),
    );
    expect(row?.textContent).toContain(`G ${en.shortcuts.sheet.thenWord} O`);
    expect(row?.textContent).toContain(en.shortcuts.sheet.remapped);
  });

  it("reads the remaps again when ngz.yaml changes", async () => {
    let remaps: Record<string, string> = {};
    const { api, emit } = working({ "shortcuts.get": async () => ({ remaps }) });
    show("en", api);
    await screen.findByText("1.2.3");
    expect(screen.queryByRole("status")).toBeNull();
    remaps = { "go.nowhere": "G N" };
    act(() => emit("vault.changed", { paths: ["ngz.yaml"] }));
    expect(await screen.findByRole("status")).toBeTruthy();
  });
});
