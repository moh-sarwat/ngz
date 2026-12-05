// @vitest-environment jsdom
// The capture screen through the whole App, with a fake bridge (ADR-0023). The previews here
// are written by hand; the parser's own tests check what a real preview holds. Nothing here
// uses AI: M1 capture is tokens and rules only, so this is the AI-off path.
import {
  type ApiEvent,
  type ApiMethod,
  type CapturePreview,
  NgzError,
  type VaultStatus,
} from "@ngz/contracts";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../api/client.js";
import { App } from "../app.js";
import { ar } from "../i18n/ar.js";
import { en } from "../i18n/en.js";
import { createI18n } from "../i18n/i18n.js";

// jsdom cannot scroll; the list of entries asks it to when shown.
beforeEach(() => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

type Answer = (input: unknown) => Promise<unknown>;
type Answers = Partial<Record<ApiMethod, Answer>>;

const OPEN: VaultStatus = { state: "open", path: "/home/u/NGZ", from: "settings" };
const info = { version: "1.2.3", platform: "linux", sqlite: { version: "3.50.0", fts5: true } };
const EMPTY: CapturePreview = { people: [], tags: [], hints: [] };

const ATLAS: CapturePreview = {
  project: { slug: "atlas", name: "Atlas checkout redesign", by: "tokens" },
  type: { key: "decision", label: "Decision", labelAr: "قرار", by: "tokens" },
  people: ["sara"],
  tags: ["legal"],
  when: { value: "2026-12-02T15:00", by: "tokens" },
  hints: [],
};

/** A preview for `#Orchard …`: an unknown project, offered as a new one. */
const orchard = (name: string): CapturePreview => ({
  ...EMPTY,
  hints: [
    { code: "PROJECT_NOT_MATCHED", raw: `#${name}` },
    { code: "TYPE_DEFAULTED", type: "note" },
  ],
  newProject: name,
});

/** What the input suggests after #, ! and @. */
const WORDS = {
  projects: [
    { slug: "atlas", name: "Atlas checkout redesign", aliases: ["الدفع الجديد"] },
    { slug: "harbor", name: "Harbor partner integration", aliases: [] },
  ],
  types: [
    { key: "decision", label: "Decision", labelAr: "قرار", letter: "d", loop: false, due: false },
  ],
  people: [{ handle: "sara", name: "Sara Haddad", aliases: ["سارة"] }],
};

const capturedIn = (project?: string) => ({
  path: "entries/2026/12/x.md",
  entry: { project },
  hints: [],
  warnings: [],
  peopleAdded: [],
});

function client(answers: Answers) {
  const listeners = new Map<ApiEvent, Array<(payload: unknown) => void>>();
  const all: Answers = {
    "app.info": async () => info,
    "shortcuts.get": async () => ({ remaps: {} }),
    "vault.status": async () => OPEN,
    "entry.preview": async () => EMPTY,
    "entry.today": async () => ({ groups: [] }),
    "entry.vocabulary": async () => WORDS,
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
  return { api, call, emit };
}

/** Shows the app with a vault open and waits for the capture input, focused. */
async function show(api: ApiClient, language: "en" | "ar" = "en") {
  const i18n = createI18n(language, document);
  render(
    <I18nextProvider i18n={i18n}>
      <App api={api} mac={false} />
    </I18nextProvider>,
  );
  const strings = language === "ar" ? ar : en;
  const box = (await screen.findByLabelText(strings.capture.label)) as HTMLTextAreaElement;
  await act(async () => {});
  return box;
}

const type = async (box: HTMLTextAreaElement, value: string) => {
  fireEvent.change(box, { target: { value } });
  await act(async () => {});
};
const press = (on: Element, init: KeyboardEventInit) =>
  fireEvent.keyDown(on, { key: "Enter", code: "Enter", ...init });
const callsTo = (call: ReturnType<typeof client>["call"], method: ApiMethod) =>
  call.mock.calls.filter(([m]) => m === method).map(([, input]) => input);

describe("capture screen", () => {
  it("opens with the cursor in the input", async () => {
    const box = await show(client({}).api);
    expect(document.activeElement).toBe(box);
    expect(box.getAttribute("dir")).toBe("auto");
  });

  it("shows a chip for each field read, and marks fields found in the words", async () => {
    const found: CapturePreview = {
      ...ATLAS,
      type: { key: "decision", label: "Decision", labelAr: "قرار", by: "rules" },
    };
    const { api, call } = client({ "entry.preview": async () => found });
    const box = await show(api);
    await type(box, "#atlas we decided @sara ^yesterday 3pm +legal");
    const chips = await screen.findByRole("list", { name: en.capture.chips.label });
    const items = [...chips.querySelectorAll("li")].map((li) => li.textContent);
    expect(items).toEqual([
      "Project Atlas checkout redesign",
      `Type Decision ${en.capture.chips.found}`,
      "Person @sara",
      "When 2026-12-02 15:00",
      "Tag +legal",
    ]);
    expect(chips.querySelector(".chip.found")?.textContent).toContain("Decision");
    expect(callsTo(call, "entry.preview").at(-1)).toEqual({
      text: "#atlas we decided @sara ^yesterday 3pm +legal",
    });
    expect(callsTo(call, "entry.capture")).toEqual([]); // a preview saves nothing
  });

  it("shows type labels in Arabic, right to left", async () => {
    const { api } = client({ "entry.preview": async () => ATLAS });
    const box = await show(api, "ar");
    await type(box, "#atlas !d تقرر");
    const chips = await screen.findByRole("list", { name: ar.capture.chips.label });
    expect(chips.textContent).toContain("قرار");
    expect(document.documentElement.dir).toBe("rtl");
  });

  it("drops a preview that answers after a newer one", async () => {
    let first: (p: CapturePreview) => void = () => {};
    const { api } = client({
      // No suggestions, so the project name shows once, in its chip.
      "entry.vocabulary": async () => ({ projects: [], types: [], people: [] }),
      "entry.preview": (input) =>
        (input as { text: string }).text === "#a"
          ? new Promise((resolve) => {
              first = resolve;
            })
          : Promise.resolve(ATLAS),
    });
    const box = await show(api);
    await type(box, "#a");
    await type(box, "#atlas");
    await screen.findByText("Atlas checkout redesign");
    await act(async () => first({ ...EMPTY, tags: ["stale"] }));
    expect(screen.queryByText("+stale")).toBeNull();
    expect(screen.getByText("Atlas checkout redesign")).toBeTruthy();
  });

  it("dashes the border when something typed isn't understood", async () => {
    const { api } = client({
      "entry.preview": async () => ({
        ...EMPTY,
        hints: [{ code: "TYPE_NOT_MATCHED", raw: "!zz" }],
      }),
    });
    const box = await show(api);
    expect(box.dataset.attention).toBeUndefined();
    await type(box, "!zz hi");
    await waitFor(() => expect(box.dataset.attention).toBe("true"));
    // A token reads left to right, also in Arabic.
    expect(screen.getByText("!zz").getAttribute("dir")).toBe("ltr");
    expect(screen.getByText("!zz").closest("li")?.textContent).toBe(
      `!zz ${en.capture.hints.TYPE_NOT_MATCHED}`,
    );
  });

  it("saves on Enter, empties the input and says where the entry went", async () => {
    const { api, call } = client({ "entry.capture": async () => capturedIn("atlas") });
    const box = await show(api);
    await type(box, "#atlas !d go");
    press(box, {});
    expect(await screen.findByRole("status")).toHaveProperty(
      "textContent",
      `${en.capture.saved.inProject} #atlas`,
    );
    expect(callsTo(call, "entry.capture")).toEqual([{ text: "#atlas !d go" }]);
    expect(box.value).toBe("");
    expect(document.activeElement).toBe(box);
  });

  it("says when an entry went to the Inbox, with what the save hinted", async () => {
    const { api } = client({
      "entry.capture": async () => ({
        ...capturedIn(undefined),
        hints: [{ code: "PROJECT_SUGGESTED", project: "harbor" }],
      }),
    });
    const box = await show(api);
    await type(box, "harbour call");
    press(box, {});
    const status = await screen.findByRole("status");
    expect(status.textContent).toContain(en.capture.saved.inbox);
    expect(status.textContent).toContain("#harbor");
  });

  it("saves with Tab and Ctrl+Enter too, until the AI exists", async () => {
    const { api, call } = client({ "entry.capture": async () => capturedIn() });
    const box = await show(api);
    await type(box, "one");
    press(box, { key: "Tab", code: "Tab" });
    await waitFor(() => expect(box.value).toBe(""));
    await type(box, "two");
    press(box, { ctrlKey: true });
    await waitFor(() => expect(callsTo(call, "entry.capture")).toHaveLength(2));
  });

  it("leaves Shift+Enter to the input for a new line, and doesn't save empty text", async () => {
    const { api, call } = client({});
    const box = await show(api);
    await type(box, "first line");
    expect(press(box, { shiftKey: true })).toBe(true); // not prevented: the newline goes in
    await type(box, "   ");
    press(box, {});
    await act(async () => {});
    expect(callsTo(call, "entry.capture")).toEqual([]);
  });

  it("keeps the text and shows the error code when saving fails", async () => {
    const { api } = client({
      "entry.capture": async () => {
        throw new NgzError("VAULT_WRITE_FAILED", "disk full");
      },
    });
    const box = await show(api);
    await type(box, "keep me");
    press(box, {});
    expect((await screen.findByRole("alert")).textContent).toContain("VAULT_WRITE_FAILED");
    expect(box.value).toBe("keep me");
  });

  it("reads the line again when the vault changes", async () => {
    let preview = orchard("Orchard");
    const { api, emit } = client({ "entry.preview": async () => preview });
    const box = await show(api);
    await type(box, "#Orchard kickoff");
    await screen.findByText(en.capture.newProject.offer, { exact: false });
    preview = { ...EMPTY, project: { slug: "orchard", name: "Orchard", by: "tokens" } };
    await act(async () => emit("vault.changed", { paths: ["projects/orchard.md"] }));
    await waitFor(() =>
      expect(screen.queryByText(en.capture.newProject.offer, { exact: false })).toBeNull(),
    );
    expect(screen.getByText("Orchard")).toBeTruthy();
  });
});

describe("Create project X?", () => {
  it("offers a #name that names no project, instead of the hint about it", async () => {
    const { api } = client({ "entry.preview": async () => orchard("Orchard") });
    const box = await show(api);
    await type(box, "#Orchard kickoff");
    const offer = await screen.findByText(en.capture.newProject.offer, { exact: false });
    expect(offer.textContent).toContain("Orchard");
    expect(screen.queryByText(en.capture.hints.PROJECT_NOT_MATCHED, { exact: false })).toBeNull();
    expect(screen.getByText(en.capture.hints.TYPE_DEFAULTED, { exact: false })).toBeTruthy();
  });

  it("creates the project with Alt+Enter, then saves the line into it", async () => {
    const { api, call } = client({
      "entry.preview": async () => orchard("Orchard"),
      "project.add": async () => ({ path: "projects/orchard.md", project: {} }),
      "entry.capture": async () => capturedIn("orchard"),
    });
    const box = await show(api);
    await type(box, "#Orchard kickoff");
    await screen.findByText(en.capture.newProject.offer, { exact: false });
    press(box, { altKey: true });
    expect((await screen.findByRole("status")).textContent).toContain("#orchard");
    const order = call.mock.calls.map(([m]) => m).filter((m) => m !== "entry.preview");
    expect(order.slice(-2)).toEqual(["project.add", "entry.capture"]);
    expect(callsTo(call, "project.add")).toEqual([{ slug: "orchard", name: "Orchard" }]);
    expect(callsTo(call, "entry.capture")).toEqual([{ text: "#Orchard kickoff" }]);
  });

  it("never creates a project on plain Enter: the line is saved as typed", async () => {
    const { api, call } = client({
      "entry.preview": async () => orchard("Orchard"),
      "entry.capture": async () => capturedIn(),
    });
    const box = await show(api);
    await type(box, "#Orchard kickoff");
    await screen.findByText(en.capture.newProject.offer, { exact: false });
    press(box, {});
    await screen.findByRole("status");
    expect(callsTo(call, "project.add")).toEqual([]);
  });

  it("does nothing on Alt+Enter when there's no offer", async () => {
    const { api, call } = client({ "entry.preview": async () => ATLAS });
    const box = await show(api);
    await type(box, "#atlas hi");
    expect(press(box, { altKey: true })).toBe(true);
    await act(async () => {});
    expect(callsTo(call, "project.add")).toEqual([]);
    expect(callsTo(call, "entry.capture")).toEqual([]);
  });

  it("asks for a short name for an Arabic name; Enter creates and saves", async () => {
    const { api, call } = client({
      "entry.preview": async () => orchard("بستان"),
      "project.add": async () => ({ path: "projects/bustan.md", project: {} }),
      "entry.capture": async () => capturedIn("bustan"),
    });
    const box = await show(api);
    await type(box, "#بستان بدأنا");
    await screen.findByText(en.capture.newProject.offer, { exact: false });
    press(box, { altKey: true });
    const slug = (await screen.findByLabelText(en.capture.newProject.slugFor, {
      exact: false,
    })) as HTMLInputElement;
    await waitFor(() => expect(document.activeElement).toBe(slug));
    expect(callsTo(call, "project.add")).toEqual([]);
    press(slug, {}); // empty: nothing happens
    fireEvent.change(slug, { target: { value: "Bad Slug" } });
    expect(screen.getByText(en.firstRun.projects.slugRule)).toBeTruthy();
    press(slug, {});
    fireEvent.change(slug, { target: { value: "bustan" } });
    press(slug, {});
    expect((await screen.findByRole("status")).textContent).toContain("#bustan");
    expect(callsTo(call, "project.add")).toEqual([{ slug: "bustan", name: "بستان" }]);
    expect(callsTo(call, "entry.capture")).toEqual([{ text: "#بستان بدأنا" }]);
  });

  it("Esc cancels the short name and goes back to the line, creating nothing", async () => {
    const { api, call } = client({ "entry.preview": async () => orchard("بستان") });
    const box = await show(api);
    await type(box, "#بستان بدأنا");
    await screen.findByText(en.capture.newProject.offer, { exact: false });
    press(box, { altKey: true });
    const slug = await screen.findByLabelText(en.capture.newProject.slugFor, { exact: false });
    press(slug, { key: "Escape", code: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(box));
    expect(box.value).toBe("#بستان بدأنا");
    expect(callsTo(call, "project.add")).toEqual([]);
  });

  it("asks for another short name when the one filled in is taken", async () => {
    const { api, call } = client({
      "entry.preview": async () => orchard("Orchard"),
      "project.add": async () => {
        throw new NgzError("VAULT_FILE_EXISTS", "projects/orchard.md exists");
      },
    });
    const box = await show(api);
    await type(box, "#Orchard kickoff");
    await screen.findByText(en.capture.newProject.offer, { exact: false });
    press(box, { altKey: true });
    expect((await screen.findByRole("alert")).textContent).toContain(en.errors.VAULT_FILE_EXISTS);
    const slug = screen.getByLabelText(en.capture.newProject.slugFor, {
      exact: false,
    }) as HTMLInputElement;
    expect(slug.value).toBe("orchard");
    expect(callsTo(call, "entry.capture")).toEqual([]);
    expect(box.value).toBe("#Orchard kickoff");
  });
});

const LATEST = {
  path: "entries/2026/12/2026-12-03T1014_decision_01JF000000.md",
  hash: "h1",
  text: "go with B #atlas !decision",
};

const entryOf = (path: string, type: string, body: string, occurred: string) => ({
  path,
  id: "01JF0000000000000000000000",
  type,
  occurred,
  created: occurred,
  people: [],
  tags: [],
  body,
  typeLabel: {
    label: type === "decision" ? "Decision" : "Note",
    labelAr: type === "decision" ? "قرار" : "ملاحظة",
  },
});

const todayAt = (hhmm: string) => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${hhmm}:00+03:00`;
};

const TODAY = {
  groups: [
    {
      project: { slug: "atlas", name: "Atlas checkout redesign" },
      entries: [entryOf(LATEST.path, "decision", "go with B\n", todayAt("10:14"))],
    },
    {
      entries: [
        entryOf("entries/2026/12/b.md", "note", "call the bank\nsecond line\n", todayAt("09:00")),
        entryOf("entries/2026/11/c.md", "note", "old visit\n", "2026-11-30T15:00:00+03:00"),
      ],
    },
  ],
};

const up = (on: Element) => fireEvent.keyDown(on, { key: "ArrowUp", code: "ArrowUp" });
const esc = (on: Element) => fireEvent.keyDown(on, { key: "Escape", code: "Escape" });

describe("today's entries", () => {
  it("lists them by project, the Inbox last, with type, first line and time", async () => {
    await show(client({ "entry.today": async () => TODAY }).api);
    const list = await screen.findByRole("region", { name: en.capture.today.title });
    const rows = [...list.querySelectorAll(".entry-list > li")];
    const headings = rows.filter((r) => r.querySelector("h4") !== null);
    expect(headings.map((h) => h.textContent)).toEqual([
      "Atlas checkout redesign #atlas",
      en.capture.today.inbox,
    ]);
    const entries = rows.filter((r) => r.classList.contains("entry-row"));
    expect(entries[0]?.textContent).toContain("Decision");
    expect(entries[0]?.textContent).toContain("10:14");
    // Rows come in order: the project, its entry, the Inbox, its entries.
    expect(rows.indexOf(entries[0] as Element)).toBe(1);
    expect(rows.indexOf(headings[1] as Element)).toBe(2);
    const bodies = [...list.querySelectorAll(".entry-row-body")].map((b) => b.textContent);
    expect(bodies).toEqual(["go with B", "call the bank", "old visit"]);
    // Another day shows its date.
    expect(entries[2]?.textContent).toContain("2026-11-30 15:00");
    for (const b of list.querySelectorAll(".entry-row-body"))
      expect(b.getAttribute("dir")).toBe("auto");
  });

  it("says when nothing is logged today", async () => {
    await show(client({}).api);
    expect(await screen.findByText(en.capture.today.empty)).toBeTruthy();
  });

  it("is read again when the vault changes", async () => {
    let answer: unknown = { groups: [] };
    const { api, call, emit } = client({ "entry.today": async () => answer });
    await show(api);
    await screen.findByText(en.capture.today.empty);
    answer = TODAY;
    await act(async () => emit("vault.changed", { paths: [LATEST.path] }));
    expect(await screen.findByText("go with B")).toBeTruthy();
    expect(callsTo(call, "entry.today").length).toBeGreaterThanOrEqual(2);
  });

  it("shows type labels in Arabic, right to left", async () => {
    await show(client({ "entry.today": async () => TODAY }).api, "ar");
    const list = await screen.findByRole("region", { name: ar.capture.today.title });
    expect(list.textContent).toContain("قرار");
    expect(list.textContent).toContain(ar.capture.today.inbox);
    expect(document.documentElement.dir).toBe("rtl");
  });
});

describe("editing the last entry", () => {
  it("↑ in an empty input brings back the newest entry with its tokens", async () => {
    const { api, call } = client({ "entry.latest": async () => ({ entry: LATEST }) });
    const box = await show(api);
    up(box);
    await waitFor(() => expect(box.value).toBe(LATEST.text));
    expect(callsTo(call, "entry.preview")).toContainEqual({ text: LATEST.text });
    expect(box.dataset.editing).toBe("true");
    expect(screen.getByText(en.capture.editing.notice, { exact: false })).toBeTruthy();
  });

  it("does nothing on ↑ when the input has text", async () => {
    const { api, call } = client({ "entry.latest": async () => ({ entry: LATEST }) });
    const box = await show(api);
    await type(box, "half a line");
    up(box);
    await act(async () => {});
    expect(callsTo(call, "entry.latest")).toEqual([]);
    expect(box.value).toBe("half a line");
  });

  it("says so when there is nothing to edit", async () => {
    const box = await show(client({ "entry.latest": async () => ({}) }).api);
    up(box);
    expect(await screen.findByText(en.capture.editing.nothing)).toBeTruthy();
    expect(box.dataset.editing).toBeUndefined();
  });

  it("Enter saves over the same entry, not as a new one", async () => {
    const update = vi.fn(async () => ({ ...capturedIn("harbor"), changed: true }));
    const { api, call } = client({
      "entry.latest": async () => ({ entry: LATEST }),
      "entry.update": update,
    });
    const box = await show(api);
    up(box);
    await waitFor(() => expect(box.value).toBe(LATEST.text));
    await type(box, "go with C #harbor !decision");
    press(box, {});
    await waitFor(() => expect(box.value).toBe(""));
    expect(update).toHaveBeenCalledWith({
      path: LATEST.path,
      hash: LATEST.hash,
      text: "go with C #harbor !decision",
    });
    expect(callsTo(call, "entry.capture")).toEqual([]);
    expect(screen.getByRole("status").textContent).toContain(en.capture.saved.editInProject);
    expect(box.dataset.editing).toBeUndefined();
  });

  it("says when the edit changed nothing", async () => {
    const { api } = client({
      "entry.latest": async () => ({ entry: LATEST }),
      "entry.update": async () => ({ ...capturedIn("atlas"), changed: false }),
    });
    const box = await show(api);
    up(box);
    await waitFor(() => expect(box.value).toBe(LATEST.text));
    press(box, {});
    expect(await screen.findByText(en.capture.saved.unchanged)).toBeTruthy();
  });

  it("Esc cancels: the input empties and nothing is saved", async () => {
    const { api, call } = client({ "entry.latest": async () => ({ entry: LATEST }) });
    const box = await show(api);
    up(box);
    await waitFor(() => expect(box.value).toBe(LATEST.text));
    esc(box);
    await act(async () => {});
    expect(box.value).toBe("");
    expect(box.dataset.editing).toBeUndefined();
    expect(document.activeElement).toBe(box);
    expect(callsTo(call, "entry.update")).toEqual([]);
    expect(callsTo(call, "entry.capture")).toEqual([]);
  });

  it("keeps the text and explains when the file changed on disk meanwhile", async () => {
    const { api } = client({
      "entry.latest": async () => ({ entry: LATEST }),
      "entry.update": async () => {
        throw new NgzError("VAULT_FILE_CHANGED", "changed");
      },
    });
    const box = await show(api);
    up(box);
    await waitFor(() => expect(box.value).toBe(LATEST.text));
    press(box, {});
    expect(await screen.findByText(en.errors.VAULT_FILE_CHANGED, { exact: false })).toBeTruthy();
    expect(box.value).toBe(LATEST.text);
    expect(box.dataset.editing).toBe("true");
  });

  it("marks the entry being edited in today's list", async () => {
    const { api } = client({
      "entry.latest": async () => ({ entry: LATEST }),
      "entry.today": async () => TODAY,
    });
    const box = await show(api);
    await screen.findByText("go with B");
    up(box);
    await waitFor(() => expect(box.value).toBe(LATEST.text));
    const current = document.querySelector('.entry-row[aria-current="true"]');
    expect(current?.textContent).toContain("go with B");
  });

  it("a new ↑ after saving edits again, and a plain Enter after Esc makes a new entry", async () => {
    const { api, call } = client({
      "entry.latest": async () => ({ entry: LATEST }),
      "entry.capture": async () => capturedIn("atlas"),
    });
    const box = await show(api);
    up(box);
    await waitFor(() => expect(box.value).toBe(LATEST.text));
    esc(box);
    await act(async () => {});
    await type(box, "fresh line");
    press(box, {});
    await waitFor(() => expect(box.value).toBe(""));
    expect(callsTo(call, "entry.capture")).toEqual([{ text: "fresh line" }]);
    expect(callsTo(call, "entry.update")).toEqual([]);
  });
});

describe("editing an entry from today's list", () => {
  const key = (name: string, code: string) =>
    fireEvent.keyDown(document.activeElement ?? document.body, { key: name, code });
  const B = "entries/2026/12/b.md";
  const B_TEXT = "call the bank\nsecond line !note";

  /** Esc leaves the input, j goes to the first entry, j again to the second. */
  async function toSecondEntry(box: HTMLTextAreaElement) {
    esc(box);
    await act(async () => {});
    key("j", "KeyJ");
    key("j", "KeyJ");
    await act(async () => {});
    expect(document.activeElement?.getAttribute("data-path")).toBe(B);
  }

  it("e opens the entry in the input; Enter saves over it", async () => {
    const update = vi.fn(async () => ({ ...capturedIn(), changed: true }));
    const { api, call } = client({
      "entry.today": async () => TODAY,
      "entry.read": async () => ({ entry: { path: B, hash: "hb", text: B_TEXT } }),
      "entry.update": update,
    });
    const box = await show(api);
    await screen.findByText("call the bank");
    await toSecondEntry(box);
    key("e", "KeyE");
    await waitFor(() => expect(box.value).toBe(B_TEXT));
    expect(callsTo(call, "entry.read")).toEqual([{ path: B }]);
    expect(document.activeElement).toBe(box);
    expect(screen.getByText(en.capture.editing.noticeList)).toBeTruthy();
    expect(
      document.querySelector('.entry-row[aria-current="true"]')?.getAttribute("data-path"),
    ).toBe(B);
    press(box, {});
    await waitFor(() => expect(box.value).toBe(""));
    expect(update).toHaveBeenCalledWith({ path: B, hash: "hb", text: B_TEXT });
    expect(callsTo(call, "entry.capture")).toEqual([]);
  });

  it("never replaces text in the input; it says to save or clear it first", async () => {
    const { api, call } = client({ "entry.today": async () => TODAY });
    const box = await show(api);
    await screen.findByText("call the bank");
    await type(box, "half a thought");
    await toSecondEntry(box);
    key("e", "KeyE");
    await act(async () => {});
    expect(box.value).toBe("half a thought");
    expect(callsTo(call, "entry.read")).toEqual([]);
    expect(screen.getByRole("status").textContent).toBe(en.capture.editing.inputBusy);
  });

  it("says so when the entry is no longer in the vault", async () => {
    const { api } = client({
      "entry.today": async () => TODAY,
      "entry.read": async () => {
        throw new NgzError("VAULT_FILE_NOT_FOUND", "gone");
      },
    });
    const box = await show(api);
    await screen.findByText("call the bank");
    await toSecondEntry(box);
    key("e", "KeyE");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(en.errors.VAULT_FILE_NOT_FOUND);
    expect(alert.textContent).toContain("VAULT_FILE_NOT_FOUND");
    expect(box.value).toBe("");
  });

  it("shows the notice in Arabic", async () => {
    const { api } = client({
      "entry.today": async () => TODAY,
      "entry.read": async () => ({ entry: { path: B, hash: "hb", text: B_TEXT } }),
    });
    const box = await show(api, "ar");
    await screen.findByText("call the bank");
    await toSecondEntry(box);
    key("e", "KeyE");
    expect(await screen.findByText(ar.capture.editing.noticeList)).toBeTruthy();
  });
});

describe("suggestions while typing (M1.7c)", () => {
  const list = () => screen.queryByRole("listbox", { name: en.capture.suggestions.label });
  const options = () =>
    [...(list()?.querySelectorAll("[role=option]") ?? [])].map((o) => o.textContent);
  const key = async (on: Element, k: string, code = k) => {
    fireEvent.keyDown(on, { key: k, code });
    await act(async () => {});
  };

  it("lists matching projects after #, and Tab puts the chosen one in the text", async () => {
    const { api, call } = client({});
    const box = await show(api);
    await type(box, "vendor late #");
    expect(options()).toEqual([
      "#atlas Atlas checkout redesign",
      "#harbor Harbor partner integration",
    ]);
    expect(box.getAttribute("aria-activedescendant")).toBe(
      list()?.querySelector("[aria-selected=true]")?.id,
    );
    await key(box, "ArrowDown");
    await key(box, "Tab");
    expect(box.value).toBe("vendor late #harbor ");
    expect(list()).toBeNull();
    expect(callsTo(call, "entry.capture")).toEqual([]);
  });

  it("Enter chooses while a token is half typed, and saves once it is whole", async () => {
    const { api, call } = client({ "entry.capture": async () => capturedIn("atlas") });
    const box = await show(api);
    await type(box, "go live #at");
    await key(box, "Enter");
    expect(box.value).toBe("go live #atlas ");
    expect(callsTo(call, "entry.capture")).toEqual([]);

    // Typed whole, the word needs no list, and Enter saves.
    await type(box, "go live #atlas");
    expect(list()).toBeNull();
    await key(box, "Enter");
    expect(callsTo(call, "entry.capture")).toEqual([{ text: "go live #atlas" }]);
  });

  it("matches Arabic aliases and people, and offers the statuses after !", async () => {
    const box = await show(client({}).api);
    await type(box, "#الدفع");
    expect(options()).toEqual(["#atlas Atlas checkout redesign"]);
    await type(box, "ask @سا");
    expect(options()).toEqual(["@sara Sara Haddad"]);
    await type(box, "!risk");
    expect(options()).toEqual(["!status at-risk At risk"]);
    await key(box, "Tab");
    expect(box.value).toBe("!status at-risk ");
  });

  it("shows no list for an entry opened to edit, so Esc still cancels the edit", async () => {
    const { api } = client({
      "entry.latest": async () => ({
        entry: { path: "entries/2026/12/x.md", hash: "h", text: "vendor late !note" },
      }),
    });
    const box = await show(api);
    await key(box, "ArrowUp");
    expect(box.value).toBe("vendor late !note");
    expect(list()).toBeNull();
    await key(box, "Escape");
    expect(box.value).toBe("");
  });

  it("Esc hides the list and keeps the text and the cursor; typing shows it again", async () => {
    const box = await show(client({}).api);
    await type(box, "#a");
    expect(list()).not.toBeNull();
    await key(box, "Escape");
    expect(list()).toBeNull();
    expect(document.activeElement).toBe(box);
    expect(box.value).toBe("#a");
    await type(box, "#at");
    expect(list()).not.toBeNull();
  });

  it("shows nothing outside a token, or for a name that matches nothing", async () => {
    const box = await show(client({}).api);
    await type(box, "plain words");
    expect(list()).toBeNull();
    await type(box, "#zzz");
    expect(list()).toBeNull();
  });
});
