// @vitest-environment jsdom
// The quick-capture window's page (ADR-0029), with a fake bridge. No AI: this is the AI-off path.
import type { ApiEvent, ApiMethod, CapturePreview } from "@ngz/contracts";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../api/client.js";
import { App } from "../app.js";
import { ar } from "../i18n/ar.js";
import { en } from "../i18n/en.js";
import { createI18n } from "../i18n/i18n.js";
import { QUICK_CLOSE_MS, QuickCapture } from "./quick-capture.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

type Answers = Partial<Record<ApiMethod, (input: unknown) => Promise<unknown>>>;

const EMPTY: CapturePreview = { people: [], tags: [], hints: [] };
const saved = (hints: unknown[] = []) => ({
  path: "entries/2026/12/x.md",
  entry: { project: "atlas" },
  hints,
  warnings: [],
  peopleAdded: [],
});

function client(answers: Answers = {}) {
  const listeners = new Map<ApiEvent, Array<(payload: unknown) => void>>();
  const all: Answers = {
    "settings.get": async () => ({ language: "en" }),
    "shortcuts.get": async () => ({ remaps: {}, quickCapture: "on" }),
    "entry.preview": async () => EMPTY,
    "entry.vocabulary": async () => ({ projects: [], types: [], people: [] }),
    "entry.capture": async () => saved(),
    "quick.close": async () => ({}),
    "quick.fit": async () => ({}),
    ...answers,
  };
  const call = vi.fn((method: ApiMethod, input: unknown) => {
    const answer = all[method];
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
  const callsTo = (method: ApiMethod) => call.mock.calls.filter(([m]) => m === method);
  return { api, call, emit, callsTo };
}

async function show(api: ApiClient, language: "en" | "ar" = "en") {
  render(
    <I18nextProvider i18n={createI18n(language, document)}>
      <QuickCapture api={api} mac={false} />
    </I18nextProvider>,
  );
  const s = language === "ar" ? ar : en;
  const box = (await screen.findByLabelText(s.capture.label)) as HTMLTextAreaElement;
  await act(async () => {});
  return box;
}

const type = async (box: HTMLTextAreaElement, value: string) => {
  fireEvent.change(box, { target: { value } });
  await act(async () => {});
};
const press = async (on: Element, key: "Enter" | "Escape") => {
  fireEvent.keyDown(on, { key, code: key });
  await act(async () => {});
};

describe("quick capture", () => {
  it("opens with the cursor in the input, the keys shown, and no list of today's entries", async () => {
    const { api, callsTo } = client();
    const box = await show(api);
    expect(document.activeElement).toBe(box);
    const keys = document.querySelector(".quick-keys")?.textContent ?? "";
    expect(keys).toContain(en.quick.save);
    expect(keys).toContain(en.quick.cancel);
    expect(callsTo("entry.today")).toEqual([]);
    expect(document.title).toBe(en.quick.title);
  });

  it("saves on Enter, says where it went, then closes and starts empty", async () => {
    const { api, callsTo } = client();
    const box = await show(api);
    await type(box, "Chose the new layout #atlas");
    await press(box, "Enter");
    expect(callsTo("entry.capture")).toEqual([
      ["entry.capture", { text: "Chose the new layout #atlas" }],
    ]);
    expect(await screen.findByRole("status")).toHaveProperty(
      "textContent",
      expect.stringContaining("#atlas"),
    );
    expect(callsTo("quick.close")).toEqual([]);
    await waitFor(() => expect(callsTo("quick.close")).toHaveLength(1), {
      timeout: QUICK_CLOSE_MS * 3,
    });
    const next = screen.getByLabelText(en.capture.label) as HTMLTextAreaElement;
    expect(next.value).toBe("");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("stays open when the result has something to read, until Esc", async () => {
    const { api, callsTo } = client({
      "entry.capture": async () => saved([{ code: "DATE_UNREADABLE", raw: "^someday" }]),
    });
    const box = await show(api);
    await type(box, "Call the bank ^someday");
    await press(box, "Enter");
    await screen.findByRole("status");
    await new Promise((r) => setTimeout(r, QUICK_CLOSE_MS * 2));
    expect(callsTo("quick.close")).toEqual([]);
    expect(document.querySelector(".quick-keys")?.textContent).toContain(en.quick.close);
    await press(box, "Escape");
    expect(callsTo("quick.close")).toHaveLength(1);
  });

  it("cancels on Esc: nothing is saved and the next one starts empty", async () => {
    const { api, callsTo } = client();
    const box = await show(api);
    await type(box, "half a thought");
    await press(box, "Escape");
    expect(callsTo("quick.close")).toHaveLength(1);
    expect(callsTo("entry.capture")).toEqual([]);
    expect((screen.getByLabelText(en.capture.label) as HTMLTextAreaElement).value).toBe("");
  });

  it("puts the cursor back in the input each time it is shown", async () => {
    const { api, emit } = client();
    const box = await show(api);
    box.blur();
    act(() => emit("quick.shown", {}));
    expect(document.activeElement).toBe(box);
  });

  it("shows its keys in Arabic", async () => {
    const { api } = client({ "settings.get": async () => ({ language: "ar" }) });
    await show(api, "ar");
    const keys = document.querySelector(".quick-keys")?.textContent ?? "";
    expect(keys).toContain(ar.quick.save);
    expect(keys).toContain(ar.quick.cancel);
    expect(document.documentElement.dir).toBe("rtl");
  });
});

describe("the main window", () => {
  it.each([
    ["en", en],
    ["ar", ar],
  ] as const)("says when another app holds the quick-capture key, in %s", async (lng, s) => {
    const { api } = client({
      "app.info": async () => ({
        version: "1.2.3",
        platform: "linux",
        sqlite: { version: "3.50.0", fts5: true },
      }),
      "vault.status": async () => ({ state: "open", path: "/v", from: "settings" }),
      "entry.today": async () => ({ groups: [] }),
      "vault.counts": async () => ({ inbox: 0, problems: 0 }),
      "shortcuts.get": async () => ({ remaps: {}, quickCapture: "taken" }),
    });
    render(
      <I18nextProvider i18n={createI18n(lng, document)}>
        <App api={api} mac={false} />
      </I18nextProvider>,
    );
    const line = await screen.findByText((_, el) =>
      Boolean(
        el?.matches("p.warning") && el.textContent?.includes(s.shortcuts.warnings.quickTaken),
      ),
    );
    expect(line.textContent).toContain("Ctrl+Alt+N");
  });
});
