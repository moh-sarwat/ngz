// @vitest-environment jsdom
// Trash and undo in the UI (M1.8c, ADR-0024 §5 and its addendum): `Del` moves the active
// entry to the trash and shows a toast with Undo; `Ctrl/Cmd+Z` outside a text box undoes the
// newest action and says what it undid, or why it couldn't. The API is a fake; the history
// itself is tested in desktop (vault-service.test.ts).
import {
  type ApiInput,
  type ApiMethod,
  type ApiOutput,
  NgzError,
  type NgzErrorCode,
  resolveShortcuts,
} from "@ngz/contracts";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../api/client.js";
import { createI18n } from "../i18n/i18n.js";
import { ShortcutProvider } from "../shortcuts/shortcuts.js";
import { EntryList, type ListEntry } from "./entry-list.js";
import { TOAST_MS, Undo } from "./undo.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const entry = (n: number): ListEntry => ({
  path: `entries/2026/12/e${n}.md`,
  id: "01JF0000000000000000000000",
  type: "note",
  occurred: "2026-12-05T09:00:00+03:00",
  created: "2026-12-05T09:01:00+03:00",
  people: [],
  tags: [],
  open: false,
  body: `entry ${n}\n`,
  typeLabel: { label: "Note", labelAr: "ملاحظة" },
});

/** A fake API. `undo` is what `entry.undo` gives back, or the code it fails with. */
function fakeApi(
  options: { undo?: ApiOutput<"entry.undo"> | NgzErrorCode; trashFails?: NgzErrorCode } = {},
) {
  const calls: Array<{ method: ApiMethod; input: unknown }> = [];
  const api: ApiClient = {
    call: (async <M extends ApiMethod>(method: M, input: ApiInput<M>) => {
      calls.push({ method, input });
      if (method === "entry.choices") return { types: [], projects: [] };
      if (method === "entry.trash") {
        if (options.trashFails !== undefined) throw new NgzError(options.trashFails, "no");
        const { path } = input as ApiInput<"entry.trash">;
        return { path, trashed: `.trash/${path}` };
      }
      if (method === "entry.undo") {
        const undo = options.undo ?? {};
        if (typeof undo === "string") throw new NgzError(undo, "no");
        return undo;
      }
      return {};
    }) as ApiClient["call"],
    on: () => () => {},
  };
  const made = (method: ApiMethod) => calls.filter((c) => c.method === method);
  return { api, made };
}

async function show(api: ApiClient, language: "en" | "ar" = "en") {
  const i18n = createI18n(language, document);
  render(
    <I18nextProvider i18n={i18n}>
      <ShortcutProvider bindings={resolveShortcuts({}).bindings} mac={false}>
        <Undo api={api}>
          <input aria-label="typing here" />
          <h3 id="t">Today</h3>
          <EntryList
            groups={[{ key: "g", heading: "g", entries: [entry(1), entry(2)] }]}
            labelledBy="t"
            whenShown={(e) => e.occurred.slice(11, 16)}
            onEdit={() => {}}
            api={api}
          />
        </Undo>
      </ShortcutProvider>
    </I18nextProvider>,
  );
  await act(async () => {});
}

async function press(key: string, code: string, ctrlKey = false) {
  fireEvent.keyDown(document.activeElement ?? document.body, { key, code, ctrlKey });
  await act(async () => {});
}

const toast = () => document.querySelector(".toast")?.textContent ?? null;

describe("Del", () => {
  it("moves the active entry to the trash and offers Undo with its keys", async () => {
    const { api, made } = fakeApi({
      undo: { undone: { action: "trash", path: "entries/2026/12/e2.md" } },
    });
    await show(api);
    await press("j", "KeyJ");
    await press("j", "KeyJ");
    await press("Delete", "Delete");
    expect(made("entry.trash")).toEqual([
      { method: "entry.trash", input: { path: "entries/2026/12/e2.md" } },
    ]);
    expect(toast()).toContain("Moved to the trash.");
    expect(toast()).toContain("Ctrl+Z");

    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));
    await act(async () => {});
    expect(made("entry.undo")).toHaveLength(1);
    expect(toast()).toBe("Put back from the trash.");
  });

  it("says why when the entry can't go to the trash, and shows no toast", async () => {
    const { api } = fakeApi({ trashFails: "VAULT_FILE_NOT_FOUND" });
    await show(api);
    await press("j", "KeyJ");
    await press("Delete", "Delete");
    expect(document.querySelector(".entry-notice")?.textContent).toContain(
      "isn't in the vault any more",
    );
    expect(toast()).toBeNull();
  });

  it("does nothing while focus is outside the list", async () => {
    const { api, made } = fakeApi();
    await show(api);
    await press("Delete", "Delete");
    expect(made("entry.trash")).toEqual([]);
  });
});

describe("Ctrl+Z", () => {
  it("undoes outside a text box and says what it undid", async () => {
    const { api, made } = fakeApi({
      undo: { undone: { action: "change", field: "project", path: "entries/2026/12/e1.md" } },
    });
    await show(api);
    await press("z", "KeyZ", true);
    expect(made("entry.undo")).toHaveLength(1);
    expect(toast()).toBe("Moved back to its project.");
  });

  it("is left to a text box while typing, so it undoes the typing there", async () => {
    const { api, made } = fakeApi();
    await show(api);
    screen.getByRole("textbox", { name: "typing here" }).focus();
    await press("z", "KeyZ", true);
    expect(made("entry.undo")).toEqual([]);
    expect(toast()).toBeNull();
  });

  it("says when there is nothing to undo", async () => {
    const { api } = fakeApi({ undo: {} });
    await show(api);
    await press("z", "KeyZ", true);
    expect(toast()).toBe("Nothing to undo.");
  });

  it.each([
    ["VAULT_FILE_CHANGED", "the file changed since"],
    ["VAULT_FILE_NOT_FOUND", "isn't in the vault any more"],
    ["VAULT_FILE_EXISTS", "still in the trash"],
  ] as const)("explains %s", async (code, text) => {
    const { api } = fakeApi({ undo: code });
    await show(api);
    await press("z", "KeyZ", true);
    expect(toast()).toContain(text);
  });

  it("shows the code of any other failure, to quote", async () => {
    const { api } = fakeApi({ undo: "VAULT_WRITE_FAILED" });
    await show(api);
    await press("z", "KeyZ", true);
    expect(toast()).toContain("Press it again");
    expect(toast()).toContain("VAULT_WRITE_FAILED");
  });

  it("speaks Arabic in Arabic", async () => {
    const { api } = fakeApi({
      undo: { undone: { action: "edit", path: "entries/2026/12/e1.md" } },
    });
    await show(api, "ar");
    await press("z", "KeyZ", true);
    expect(toast()).toBe("تم التراجع عن التعديل.");
  });
});

describe("the toast", () => {
  it("goes after a while, but stays while the pointer is on it", async () => {
    vi.useFakeTimers();
    const { api } = fakeApi({ undo: {} });
    await show(api);
    await press("z", "KeyZ", true);
    expect(toast()).not.toBeNull();

    const region = screen.getByText("Nothing to undo.").closest(".toast-region") as HTMLElement;
    fireEvent.pointerEnter(region);
    await act(async () => vi.advanceTimersByTime(TOAST_MS * 2));
    expect(toast()).not.toBeNull();

    fireEvent.pointerLeave(region);
    await act(async () => vi.advanceTimersByTime(TOAST_MS));
    expect(toast()).toBeNull();
  });
});
