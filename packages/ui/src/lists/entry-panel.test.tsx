// @vitest-environment jsdom
// Changing entries from the list (M1.8b, ADR-0024 and its addendum): `x` resolves an open
// loop with a note, `t` picks a type by letter, `p` moves to a project, `d` reads a date.
// The API is a fake; what the main process does with the calls is tested in desktop.
import {
  type ApiInput,
  type ApiMethod,
  type ApiOutput,
  NgzError,
  resolveShortcuts,
} from "@ngz/contracts";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../api/client.js";
import { createI18n } from "../i18n/i18n.js";
import { ShortcutProvider } from "../shortcuts/shortcuts.js";
import { EntryList, type ListEntry } from "./entry-list.js";
import { dateInWords } from "./entry-panel.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const entry = (n: number, over: Partial<ListEntry> = {}): ListEntry => ({
  path: `entries/2026/12/e${n}.md`,
  id: "01JF0000000000000000000000",
  type: "note",
  occurred: "2026-12-05T09:00:00+03:00",
  created: "2026-12-05T09:01:00+03:00",
  people: [],
  tags: [],
  open: false,
  body: `entry ${n}\nmore\n`,
  typeLabel: { label: "Note", labelAr: "ملاحظة" },
  ...over,
});

const CHOICES: ApiOutput<"entry.choices"> = {
  types: [
    { key: "blocker", label: "Blocker", labelAr: "عائق", letter: "b", loop: true, due: false },
    { key: "action", label: "Action", labelAr: "إجراء", letter: "a", loop: true, due: true },
    { key: "note", label: "Note", labelAr: "ملاحظة", letter: "n", loop: false, due: false },
  ],
  projects: [
    { slug: "atlas", name: "Atlas checkout redesign" },
    { slug: "harbor", name: "Harbor partner integration" },
  ],
};

type Calls = Array<{ method: ApiMethod; input: unknown }>;

/** A fake API: answers choices and dates, records the rest, and can be told to fail. */
function fakeApi(options: { fail?: ApiMethod } = {}) {
  const calls: Calls = [];
  const api: ApiClient = {
    call: (async <M extends ApiMethod>(method: M, input: ApiInput<M>) => {
      calls.push({ method, input });
      if (method === options.fail) throw new NgzError("VAULT_FILE_NOT_FOUND", "gone");
      if (method === "entry.choices") return CHOICES;
      if (method === "entry.readDate") {
        const { text } = input as ApiInput<"entry.readDate">;
        if (text === "fri") return { date: { date: "2026-12-11" } };
        if (text === "yesterday 3pm") return { date: { date: "2026-12-04", time: "15:00" } };
        return {};
      }
      return {};
    }) as ApiClient["call"],
    on: () => () => {},
  };
  const saves = () =>
    calls.filter((c) => c.method === "entry.change" || c.method === "entry.resolve");
  return { api, calls, saves };
}

async function show(entries: ListEntry[], api: ApiClient, language: "en" | "ar" = "en") {
  const i18n = createI18n(language, document);
  render(
    <I18nextProvider i18n={i18n}>
      <ShortcutProvider bindings={resolveShortcuts({}).bindings} mac={false}>
        <h3 id="t">Today</h3>
        <EntryList
          groups={[{ key: "g", heading: "g", entries }]}
          labelledBy="t"
          whenShown={(e) => e.occurred.slice(11, 16)}
          onEdit={() => {}}
          api={api}
        />
      </ShortcutProvider>
    </I18nextProvider>,
  );
  await act(async () => {}); // choices arrive
}

/** Presses a key where focus is, as the user would; `code` is the physical key. */
async function press(key: string, code = key.length === 1 ? `Key${key.toUpperCase()}` : key) {
  fireEvent.keyDown(document.activeElement ?? document.body, { key, code });
  await act(async () => {});
}

async function type(text: string) {
  const el = document.activeElement as HTMLInputElement;
  fireEvent.change(el, { target: { value: text } });
  await act(async () => {});
}

const focusedPath = () => document.activeElement?.getAttribute("data-path");

describe("x resolves an open loop", () => {
  it("saves the note typed, then closes and puts focus back on the entry", async () => {
    const { api, saves } = fakeApi();
    await show([entry(1, { type: "blocker", open: true })], api);
    await press("j");
    await press("x");
    expect(screen.getByRole("textbox", { name: "How was it resolved?" })).toBe(
      document.activeElement,
    );
    await type("keys arrived");
    await press("Enter");
    expect(saves()).toEqual([
      { method: "entry.resolve", input: { path: "entries/2026/12/e1.md", text: "keys arrived" } },
    ]);
    expect(document.querySelector(".entry-panel")).toBeNull();
    expect(focusedPath()).toBe("entries/2026/12/e1.md");
  });

  it("left empty, saves 'Resolved: <first line>' in the app's language", async () => {
    const { api, saves } = fakeApi();
    await show([entry(1, { type: "blocker", open: true })], api, "ar");
    await press("j");
    await press("x");
    await press("Enter");
    expect(saves()[0]?.input).toEqual({ path: "entries/2026/12/e1.md", text: "أُغلقت: entry 1" });
  });

  it("on an entry that is not an open loop, says so and saves nothing", async () => {
    const { api, saves } = fakeApi();
    await show([entry(1)], api);
    await press("j");
    await press("x");
    expect(screen.getByRole("status").textContent).toContain("Only an open loop");
    expect(document.querySelector(".entry-panel")).toBeNull();
    expect(saves()).toEqual([]);
  });

  it("Esc cancels without saving", async () => {
    const { api, saves } = fakeApi();
    await show([entry(1, { type: "action", open: true })], api);
    await press("j");
    await press("x");
    await type("half typed");
    await press("Escape");
    expect(document.querySelector(".entry-panel")).toBeNull();
    expect(saves()).toEqual([]);
    expect(focusedPath()).toBe("entries/2026/12/e1.md");
  });

  it("shows why a save failed and stays open", async () => {
    const { api } = fakeApi({ fail: "entry.resolve" });
    await show([entry(1, { type: "blocker", open: true })], api);
    await press("j");
    await press("x");
    await press("Enter");
    expect(screen.getByRole("alert").textContent).toContain("VAULT_FILE_NOT_FOUND");
    expect(document.querySelector(".entry-panel")).not.toBeNull();
  });
});

describe("t changes the type", () => {
  it("lists the types with the current one chosen; a letter picks at once", async () => {
    const { api, saves } = fakeApi();
    await show([entry(1)], api);
    await press("j");
    await press("t");
    const list = screen.getByRole("listbox", { name: "Change the type" });
    expect(list).toBe(document.activeElement);
    const selected = screen.getByRole("option", { selected: true });
    expect(selected.textContent).toBe("n Note");
    await press("a");
    expect(saves()).toEqual([
      {
        method: "entry.change",
        input: { path: "entries/2026/12/e1.md", change: { field: "type", type: "action" } },
      },
    ]);
  });

  it("takes the letter by physical key, so it works on an Arabic layout", async () => {
    const { api, saves } = fakeApi();
    await show([entry(1)], api, "ar");
    await press("j");
    await press("t");
    await press("ﻻ", "KeyB"); // the B key on an Arabic keyboard
    expect(saves()[0]?.input).toMatchObject({ change: { type: "blocker" } });
  });

  it("arrows and Enter pick too; list keys like j do nothing while it is open", async () => {
    const { api, saves } = fakeApi();
    await show([entry(1), entry(2)], api);
    await press("j");
    await press("t");
    await press("j");
    expect(document.querySelector(".entry-panel")).not.toBeNull();
    await press("ArrowUp");
    await press("Enter");
    expect(saves()[0]?.input).toMatchObject({
      path: "entries/2026/12/e1.md",
      change: { type: "action" },
    });
  });

  it("refuses a system type and says why", async () => {
    const { api } = fakeApi();
    await show([entry(1, { type: "resolution" })], api);
    await press("j");
    await press("t");
    expect(screen.getByRole("status").textContent).toContain("can't be changed");
    expect(document.querySelector(".entry-panel")).toBeNull();
  });
});

describe("p changes the project", () => {
  it("filters as you type, Enter moves it", async () => {
    const { api, saves } = fakeApi();
    await show([entry(1, { project: "atlas" })], api);
    await press("j");
    await press("p");
    expect(screen.getByRole("option", { selected: true }).textContent).toContain("Atlas");
    await type("harb");
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Harbor partner integration #harbor",
    ]);
    await press("Enter");
    expect(saves()[0]?.input).toEqual({
      path: "entries/2026/12/e1.md",
      change: { field: "project", project: "harbor" },
    });
  });

  it("offers the Inbox first; Up and Down move without leaving the box", async () => {
    const { api, saves } = fakeApi();
    await show([entry(1, { project: "atlas" })], api);
    await press("j");
    await press("p");
    await press("ArrowUp");
    expect(screen.getByRole("option", { selected: true }).textContent).toBe("No project (Inbox)");
    await press("Enter");
    expect(saves()[0]?.input).toMatchObject({ change: { field: "project", project: null } });
  });

  it("says when no project matches", async () => {
    const { api } = fakeApi();
    await show([entry(1)], api);
    await press("j");
    await press("p");
    await type("zzz");
    expect(screen.getByText("No project matches.")).toBeTruthy();
  });
});

describe("d changes the date", () => {
  it("on a type with a due date, reads the words and sets the due date", async () => {
    const { api, saves } = fakeApi();
    await show([entry(1, { type: "action", open: true })], api);
    await press("j");
    await press("d");
    expect(screen.getByRole("textbox", { name: "Due date" })).toBe(document.activeElement);
    await type("fri");
    expect(document.querySelector(".entry-panel-read")?.textContent).toBe(
      "Friday, December 11, 2026",
    );
    await press("Enter");
    expect(saves()).toEqual([
      {
        method: "entry.change",
        input: { path: "entries/2026/12/e1.md", change: { field: "due", due: "2026-12-11" } },
      },
    ]);
  });

  it("Enter on an empty box removes the due date", async () => {
    const { api, saves } = fakeApi();
    await show([entry(1, { type: "action", due: "2026-12-10" })], api);
    await press("j");
    await press("d");
    expect(screen.getByText("Leave it empty to remove the due date.")).toBeTruthy();
    await press("Enter");
    expect(saves()[0]?.input).toMatchObject({ change: { field: "due", due: null } });
  });

  it("on other types, changes when it happened, time included", async () => {
    const { api, saves } = fakeApi();
    await show([entry(1)], api);
    await press("j");
    await press("d");
    expect(screen.getByRole("textbox", { name: "When it happened" })).toBeTruthy();
    await type("yesterday 3pm");
    await press("Enter");
    expect(saves()[0]?.input).toMatchObject({
      change: { field: "occurred", when: { date: "2026-12-04", time: "15:00" } },
    });
  });

  it("says when the words are no date, and saves nothing", async () => {
    const { api, saves } = fakeApi();
    await show([entry(1)], api);
    await press("j");
    await press("d");
    await type("banana");
    expect(document.querySelector(".entry-panel-read")?.textContent).toBe(
      "NGZ can't read that as a date.",
    );
    await press("Enter");
    expect(saves()).toEqual([]);
    expect(document.querySelector(".entry-panel")).not.toBeNull();
  });
});

describe("dateInWords", () => {
  it("writes the date in the app's language, with Western digits in Arabic", () => {
    expect(dateInWords({ date: "2026-12-11", time: "15:00" }, "en")).toBe(
      "Friday, December 11, 2026 15:00",
    );
    const ar = dateInWords({ date: "2026-12-11" }, "ar");
    expect(ar).toContain("الجمعة");
    expect(ar).toContain("11");
  });
});
