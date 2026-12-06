// @vitest-environment jsdom
// Search (`/`, ADR-0028) through the whole App, with a fake bridge. The index's and the
// service's own tests check the matching itself (Arabic folding, every word required). Nothing
// here uses AI, so this is the AI-off path.
import type { ApiEvent, ApiMethod, ApiOutput, TodayEntry, VaultStatus } from "@ngz/contracts";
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

const entry = (n: number, over: Partial<TodayEntry> = {}): TodayEntry => ({
  path: `entries/2026/12/e${n}.md`,
  id: `01JF${String(n).padStart(4, "0")}${"0".repeat(18)}`,
  type: "note",
  occurred: "2026-12-04T09:30:00+03:00",
  created: "2026-12-04T09:31:00+03:00",
  people: [],
  tags: [],
  body: `entry ${n}\n`,
  typeLabel: { label: "Note", labelAr: "ملاحظة" },
  open: false,
  ...over,
});

const ENTRIES: TodayEntry[] = [
  entry(1, { project: "atlas", body: "vendor call went well\n" }),
  entry(2, {
    occurred: "2026-12-01T11:00:00+03:00",
    body: "vendor contract, no project yet\n",
  }),
  entry(3, { project: "harbor", body: "مراجعة العقد مع سارة\n" }),
];

type Found = ApiOutput<"search.run">;

/** A fake bridge whose search finds entries holding every word typed, plain substring. */
function client(answer?: (query: string) => Found | Promise<Found>) {
  const listeners = new Map<ApiEvent, Array<(payload: unknown) => void>>();
  const search = (query: string): Found => {
    const words = query.trim().split(/\s+/);
    const entries = ENTRIES.filter((e) => words.every((w) => e.body.includes(w)));
    return { entries, total: entries.length, unreadable: 0 };
  };
  const answers: Partial<Record<ApiMethod, (input: unknown) => Promise<unknown>>> = {
    "app.info": async () => info,
    "shortcuts.get": async () => ({ remaps: {} }),
    "vault.status": async () => OPEN,
    "entry.preview": async () => ({ people: [], tags: [], hints: [] }),
    "entry.today": async () => ({ groups: [] }),
    "entry.vocabulary": async () => ({ projects: [], types: [], people: [] }),
    "entry.choices": async () => ({ types: [], projects: [] }),
    "timeline.view": async () => ({ entries: ENTRIES }),
    "search.run": async (input) => {
      const { query } = input as { query: string };
      return (answer ?? search)(query);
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
    for (const l of listeners.get(event) ?? []) l(payload);
    await act(async () => {});
  };
  return { api, call, emit };
}

/** Presses keys where focus is, one after the other, as the user would. */
async function keys(...codes: string[]) {
  for (const code of codes) {
    const key =
      code === "Slash" ? "/" : code.startsWith("Key") ? code.slice(3).toLowerCase() : code;
    fireEvent.keyDown(document.activeElement ?? document.body, { key, code });
    await act(async () => {});
  }
}

/** Shows the app, leaves the capture input and presses `/`. */
async function showSearch(api: ApiClient, language: "en" | "ar" = "en") {
  const i18n = createI18n(language, document);
  render(
    <I18nextProvider i18n={i18n}>
      <App api={api} mac={false} />
    </I18nextProvider>,
  );
  const strings = language === "ar" ? ar : en;
  await screen.findByLabelText(strings.capture.label);
  await act(async () => {});
  await keys("Escape", "Slash");
}

const box = () => screen.getByRole("searchbox");
async function type(text: string) {
  fireEvent.change(box(), { target: { value: text } });
  await act(async () => {});
}
const headings = () => screen.getAllByRole("heading", { level: 4 }).map((h) => h.textContent);
const rows = () => screen.getAllByRole("listitem").filter((li) => li.dataset.kind === "entry");
const bodies = () => rows().map((r) => r.querySelector(".entry-row-body")?.textContent);

describe("the search screen", () => {
  it("/ opens it with the cursor in the box and a line saying what search does", async () => {
    const { api } = client();
    await showSearch(api);
    expect(screen.getByRole("heading", { level: 2, name: "Search" })).toBeTruthy();
    expect(document.activeElement).toBe(box());
    expect(
      within(screen.getByRole("navigation")).getByRole("button", { name: /Search/ }),
    ).toHaveProperty("ariaCurrent", "page");
    expect(screen.getByText(en.search.empty)).toBeTruthy();
    expect(box().getAttribute("dir")).toBe("auto");
  });

  it("shows matching entries by day as you type, each with its #project", async () => {
    const { api } = client();
    await showSearch(api);
    await type("vendor");
    expect(headings()).toEqual(["Friday, December 4, 2026", "Tuesday, December 1, 2026"]);
    expect(bodies()).toEqual(["vendor call went well", "vendor contract, no project yet"]);
    expect(rows()[0]?.querySelector(".entry-row-project")?.textContent).toBe("#atlas");
    expect(screen.getByRole("status").textContent).toBe("Entries found: 2");

    await type("vendor call");
    expect(bodies()).toEqual(["vendor call went well"]);

    await type("zebra");
    expect(screen.getByText(en.search.none)).toBeTruthy();
  });

  it("Esc leaves the box for the list; j moves and e opens the entry in capture", async () => {
    const { api, call } = client();
    await showSearch(api);
    await type("vendor");
    await keys("Escape");
    expect(document.activeElement).not.toBe(box());
    await keys("KeyJ", "KeyJ");
    expect(document.activeElement?.textContent).toContain("vendor contract");
    await keys("KeyE");
    expect(
      call.mock.calls.some(
        ([m, i]) => m === "entry.read" && (i as { path: string }).path === "entries/2026/12/e2.md",
      ),
    ).toBe(true);
  });

  it("keeps the text after leaving, and / on the screen puts the cursor back", async () => {
    const { api } = client();
    await showSearch(api);
    await type("vendor");
    await keys("Escape", "KeyG", "KeyT");
    expect(screen.getByRole("heading", { level: 2, name: "Timeline" })).toBeTruthy();
    await keys("Slash");
    expect(box()).toHaveProperty("value", "vendor");
    expect(bodies()).toHaveLength(2);
    await keys("Escape", "Slash");
    expect(document.activeElement).toBe(box());
  });

  it("says when results are capped and when unreadable files match", async () => {
    const { api } = client(() => ({
      entries: [ENTRIES[0] as TodayEntry],
      total: 1500,
      unreadable: 2,
    }));
    await showSearch(api);
    await type("vendor");
    expect(screen.getByRole("status").textContent).toBe("Showing the newest 1 of 1500");
    expect(screen.getByText(/Files NGZ couldn't read also match: 2/)).toBeTruthy();
  });

  it("shows only the answer to the latest text, whatever order answers come in", async () => {
    const pending: Array<(found: Found) => void> = [];
    const { api } = client(() => new Promise<Found>((resolve) => pending.push(resolve)));
    await showSearch(api);
    await type("vendor");
    await type("vendor call");
    const [first, second] = pending;
    await act(async () => {
      second?.({ entries: [ENTRIES[0] as TodayEntry], total: 1, unreadable: 0 });
    });
    await act(async () => {
      first?.({ entries: ENTRIES, total: 3, unreadable: 0 });
    });
    expect(bodies()).toEqual(["vendor call went well"]);
  });

  it("searches again when the vault changes", async () => {
    const { api, call, emit } = client();
    await showSearch(api);
    await type("vendor");
    const before = call.mock.calls.filter(([m]) => m === "search.run").length;
    await emit("vault.changed", { paths: [] });
    expect(call.mock.calls.filter(([m]) => m === "search.run").length).toBe(before + 1);
  });

  it("does not call the bridge for an empty box", async () => {
    const { api, call } = client();
    await showSearch(api);
    await type("   ");
    expect(call.mock.calls.some(([m]) => m === "search.run")).toBe(false);
    expect(screen.getByText(en.search.empty)).toBeTruthy();
  });

  it("works in Arabic: the strings and an Arabic query", async () => {
    const { api } = client();
    await showSearch(api, "ar");
    expect(screen.getByRole("heading", { level: 2, name: ar.search.title })).toBeTruthy();
    await type("العقد");
    expect(bodies()).toEqual(["مراجعة العقد مع سارة"]);
    expect(screen.getByRole("status").textContent).toBe("المُدخَلات الموجودة: 1");
  });
});
