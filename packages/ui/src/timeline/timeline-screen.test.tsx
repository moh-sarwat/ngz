// @vitest-environment jsdom
// The timeline (`g t`, ADR-0026) through the whole App, with a fake bridge. The service's own
// tests check what a real `timeline.view` holds. Nothing here uses AI, so this is the AI-off
// path.
import type { ApiEvent, ApiMethod, TodayEntry, VaultStatus } from "@ngz/contracts";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../api/client.js";
import { App } from "../app.js";
import { ar } from "../i18n/ar.js";
import { en } from "../i18n/en.js";
import { createI18n } from "../i18n/i18n.js";
import { timelineGroups } from "./timeline-screen.js";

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

// Newest happened first, as `timeline.view` gives them. The decision was logged on the 4th
// about the 1st, so by when logged it moves up to the 4th.
const ENTRIES: TodayEntry[] = [
  entry(1, { project: "atlas", body: "vendor call went well\n" }),
  entry(2, {
    occurred: "2026-12-03T16:00:00+03:00",
    created: "2026-12-03T16:05:00+03:00",
    body: "no project yet\n",
  }),
  entry(3, {
    project: "harbor",
    type: "decision",
    typeLabel: { label: "Decision", labelAr: "قرار" },
    occurred: "2026-12-01T11:00:00+03:00",
    created: "2026-12-04T10:00:00+03:00",
    people: ["sara"],
    body: "went with vendor B\n",
  }),
];

function client(entries: TodayEntry[] = ENTRIES) {
  const listeners = new Map<ApiEvent, Array<(payload: unknown) => void>>();
  const answers: Partial<Record<ApiMethod, (input: unknown) => Promise<unknown>>> = {
    "app.info": async () => info,
    "shortcuts.get": async () => ({ remaps: {} }),
    "vault.status": async () => OPEN,
    "entry.preview": async () => ({ people: [], tags: [], hints: [] }),
    "entry.today": async () => ({ groups: [] }),
    "entry.vocabulary": async () => ({ projects: [], types: [], people: [] }),
    "entry.choices": async () => ({ types: [], projects: [] }),
    "timeline.view": async () => ({ entries }),
  };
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
    const key = code.startsWith("Key") ? code.slice(3).toLowerCase() : code;
    fireEvent.keyDown(document.activeElement ?? document.body, { key, code });
    await act(async () => {});
  }
}

/** Shows the app, leaves the capture input and presses `g t`. */
async function showTimeline(api: ApiClient, language: "en" | "ar" = "en") {
  const i18n = createI18n(language, document);
  render(
    <I18nextProvider i18n={i18n}>
      <App api={api} mac={false} />
    </I18nextProvider>,
  );
  const strings = language === "ar" ? ar : en;
  await screen.findByLabelText(strings.capture.label);
  await act(async () => {});
  await keys("Escape", "KeyG", "KeyT");
}

const headings = () => screen.getAllByRole("heading", { level: 4 }).map((h) => h.textContent);
const rows = () => screen.getAllByRole("listitem").filter((li) => li.dataset.kind === "entry");
const bodies = () => rows().map((r) => r.querySelector(".entry-row-body")?.textContent);

describe("timelineGroups", () => {
  it("groups by the day each entry happened, in the order given", () => {
    const groups = timelineGroups(ENTRIES, "happened", "en");
    expect(groups.map((g) => g.key)).toEqual([
      "day:2026-12-04",
      "day:2026-12-03",
      "day:2026-12-01",
    ]);
    expect(groups[0]?.heading).toBe("Friday, December 4, 2026");
  });

  it("orders by when logged, newest first, and groups by that day", () => {
    const groups = timelineGroups(ENTRIES, "logged", "en");
    expect(groups.map((g) => [g.key, g.entries.map((e) => e.path)])).toEqual([
      ["day:2026-12-04", ["entries/2026/12/e3.md", "entries/2026/12/e1.md"]],
      ["day:2026-12-03", ["entries/2026/12/e2.md"]],
    ]);
  });

  it("compares logged times across time zones by the moment, not the text", () => {
    const a = entry(1, { created: "2026-12-04T10:00:00+03:00" }); // 07:00 UTC
    const b = entry(2, { created: "2026-12-04T08:00:00+00:00" }); // 08:00 UTC
    const groups = timelineGroups([a, b], "logged", "en");
    expect(groups[0]?.entries.map((e) => e.path)).toEqual([b.path, a.path]);
  });
});

describe("the timeline screen", () => {
  it("g t shows every entry by the day it happened, each with its #project", async () => {
    const { api } = client();
    await showTimeline(api);
    expect(screen.getByRole("heading", { level: 2, name: "Timeline" })).toBeTruthy();
    expect(
      within(screen.getByRole("navigation")).getByRole("button", { name: /Timeline/ }),
    ).toHaveProperty("ariaCurrent", "page");
    expect(headings()).toEqual([
      "Friday, December 4, 2026",
      "Thursday, December 3, 2026",
      "Tuesday, December 1, 2026",
    ]);
    expect(bodies()).toEqual(["vendor call went well", "no project yet", "went with vendor B"]);
    // The Inbox entry has no #project.
    expect(rows().map((r) => r.querySelector(".entry-row-project")?.textContent ?? null)).toEqual([
      "#atlas",
      null,
      "#harbor",
    ]);
    expect(rows().map((r) => r.querySelector("time")?.textContent)).toEqual([
      "09:30",
      "16:00",
      "11:00",
    ]);
  });

  it("w switches to when logged and back; the order is kept after leaving", async () => {
    const { api } = client();
    await showTimeline(api);
    const pressed = () =>
      screen.getAllByRole("button", { pressed: true }).map((b) => b.textContent);
    expect(pressed()).toEqual(["When it happened"]);

    await keys("KeyW");
    expect(pressed()).toEqual(["When logged"]);
    expect(headings()).toEqual(["Friday, December 4, 2026", "Thursday, December 3, 2026"]);
    expect(bodies()).toEqual(["went with vendor B", "vendor call went well", "no project yet"]);
    expect(rows()[0]?.querySelector("time")?.textContent).toBe("10:00");

    await keys("KeyG", "KeyC", "Escape", "KeyG", "KeyT");
    expect(pressed()).toEqual(["When logged"]);

    await keys("KeyW");
    expect(pressed()).toEqual(["When it happened"]);
  });

  it("the order buttons work with a click, and show the key", async () => {
    const { api } = client();
    await showTimeline(api);
    const group = screen.getByRole("group", { name: "Days by" });
    expect(group.textContent).toContain("W");
    fireEvent.click(within(group).getByRole("button", { name: "When logged" }));
    await act(async () => {});
    expect(bodies()[0]).toBe("went with vendor B");
  });

  it("list keys work on its rows: j moves, e opens the entry in the capture input", async () => {
    const { api, call } = client();
    await showTimeline(api);
    await keys("KeyJ", "KeyJ");
    expect(document.activeElement?.textContent).toContain("no project yet");
    await keys("KeyE");
    expect(
      call.mock.calls.some(
        ([m, i]) => m === "entry.read" && (i as { path: string }).path === "entries/2026/12/e2.md",
      ),
    ).toBe(true);
  });

  it("reads again when the vault changes", async () => {
    const { api, call, emit } = client();
    await showTimeline(api);
    const before = call.mock.calls.filter(([m]) => m === "timeline.view").length;
    await emit("vault.changed", { paths: ["entries/2026/12/e9.md"] });
    expect(call.mock.calls.filter(([m]) => m === "timeline.view").length).toBe(before + 1);
  });

  it("says so when nothing is logged", async () => {
    const { api } = client([]);
    await showTimeline(api);
    expect(screen.getByText(en.timeline.empty)).toBeTruthy();
  });

  it("speaks Arabic, with Arabic day headings", async () => {
    const { api } = client();
    await showTimeline(api, "ar");
    expect(screen.getByRole("heading", { level: 2, name: ar.timeline.title })).toBeTruthy();
    expect(screen.getByRole("button", { name: ar.timeline.logged })).toBeTruthy();
    expect(headings()[0]).toContain("ديسمبر");
    expect(rows()[1]?.textContent).toContain("ملاحظة");
  });
});

describe("filtering the timeline (M1.10b)", () => {
  const box = () => screen.getByRole("textbox", { name: /^Filter/ });
  const type = async (value: string) => {
    fireEvent.change(box(), { target: { value } });
    await act(async () => {});
  };

  it("f puts the cursor in the box; the list follows as tokens are typed", async () => {
    const { api } = client();
    await showTimeline(api);
    expect(box().getAttribute("placeholder")).toBe("#project !type @person");
    await keys("KeyF");
    expect(document.activeElement).toBe(box());

    await type("#atlas ");
    expect(bodies()).toEqual(["vendor call went well"]);
    expect(screen.getByText("Showing 1 of 3")).toBeTruthy();

    // Several of one kind: any of them.
    await type("#atlas #harbor ");
    expect(bodies()).toEqual(["vendor call went well", "went with vendor B"]);
    // Different kinds: all of them.
    await type("#atlas #harbor @sara ");
    expect(bodies()).toEqual(["went with vendor B"]);
    await type("#atlas !decision ");
    expect(screen.getByText(en.timeline.filter.none)).toBeTruthy();
  });

  it("Enter leaves the box for the list, keeping the filter; j moves in it", async () => {
    const { api } = client();
    await showTimeline(api);
    await keys("KeyF");
    await type("!note ");
    await keys("Enter");
    expect(document.activeElement).not.toBe(box());
    expect(bodies()).toEqual(["vendor call went well", "no project yet"]);
    await keys("KeyJ", "KeyJ");
    expect(document.activeElement?.textContent).toContain("no project yet");
  });

  it("suggests after #, ! and @ as the capture input does; Enter chooses", async () => {
    const { api } = client();
    await showTimeline(api);
    await keys("KeyF");
    await type("#ha");
    const list = screen.getByRole("listbox", { name: en.capture.suggestions.label });
    expect(
      within(list)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["#harbor harbor"]);
    await keys("Enter");
    expect(box()).toHaveProperty("value", "#harbor ");
    expect(document.activeElement).toBe(box());
    expect(bodies()).toEqual(["went with vendor B"]);
  });

  it("names what it can't use and leaves it out", async () => {
    const { api } = client();
    await showTimeline(api);
    await keys("KeyF");
    await type("#nosuch vendor");
    expect(bodies()).toHaveLength(3);
    const notes = screen.getAllByRole("listitem").filter((li) => li.closest(".timeline-filter"));
    expect(notes.map((n) => n.textContent)).toEqual([
      `#nosuch ${en.timeline.filter.notes.project}`,
      `vendor ${en.timeline.filter.notes.words}`,
    ]);
  });

  it("is kept after leaving; Shift+F and the Clear button clear it", async () => {
    const { api } = client();
    await showTimeline(api);
    await keys("KeyF");
    await type("#atlas ");
    await keys("Escape", "KeyG", "KeyC", "Escape", "KeyG", "KeyT");
    expect(box()).toHaveProperty("value", "#atlas ");
    expect(bodies()).toEqual(["vendor call went well"]);

    fireEvent.keyDown(document.body, { key: "F", code: "KeyF", shiftKey: true });
    await act(async () => {});
    expect(box()).toHaveProperty("value", "");
    expect(bodies()).toHaveLength(3);

    await type("#harbor ");
    const clear = screen.getByRole("button", { name: /^Clear/ });
    expect(clear.textContent).toContain("Shift");
    fireEvent.click(clear);
    await act(async () => {});
    expect(bodies()).toHaveLength(3);
  });

  it("has no box when nothing is logged", async () => {
    const { api } = client([]);
    await showTimeline(api);
    expect(screen.queryByRole("textbox", { name: /^Filter/ })).toBeNull();
  });

  it("speaks Arabic", async () => {
    const { api } = client();
    await showTimeline(api, "ar");
    const arBox = screen.getByRole("textbox", { name: new RegExp(`^${ar.timeline.filter.label}`) });
    fireEvent.change(arBox, { target: { value: "!قرار " } });
    await act(async () => {});
    expect(bodies()).toEqual(["went with vendor B"]);
    expect(screen.getByText("المعروض 1 من 3")).toBeTruthy();
  });
});
