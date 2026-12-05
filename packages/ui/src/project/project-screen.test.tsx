// @vitest-environment jsdom
// The `g p` picker and the project screen through the whole App, with a fake bridge
// (ADR-0025). The service's own tests check what a real `project.view` holds. Nothing here
// uses AI, so this is the AI-off path.
import {
  type ApiEvent,
  type ApiMethod,
  NgzError,
  type ProjectListItem,
  type ProjectView,
  type TodayEntry,
  type VaultStatus,
} from "@ngz/contracts";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../api/client.js";
import { App } from "../app.js";
import { ar } from "../i18n/ar.js";
import { en } from "../i18n/en.js";
import { createI18n } from "../i18n/i18n.js";
import { filterProjects } from "./project-picker.js";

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
  { slug: "harbor", name: "Harbor partner integration", aliases: ["partner api"], status: "unset" },
  {
    slug: "atlas",
    name: "Atlas checkout redesign",
    aliases: ["checkout", "الدفع الجديد"],
    status: "at-risk",
    lastLogged: "2026-12-02T16:00:03+03:00",
  },
];

const entry = (n: number, over: Partial<TodayEntry> = {}): TodayEntry => ({
  path: `entries/2026/12/e${n}.md`,
  id: `01JF${String(n).padStart(4, "0")}${"0".repeat(18)}`,
  type: "note",
  project: "atlas",
  occurred: "2026-12-04T09:30:00+03:00",
  created: "2026-12-04T09:31:00+03:00",
  people: [],
  tags: [],
  body: `entry ${n}\n`,
  typeLabel: { label: "Note", labelAr: "ملاحظة" },
  open: false,
  ...over,
});

const late = entry(1, {
  type: "action",
  due: "2020-01-01",
  open: true,
  body: "send the contract\n",
  typeLabel: { label: "Action", labelAr: "إجراء" },
});
const undated = entry(2, {
  type: "action",
  open: true,
  body: "call legal\n",
  typeLabel: { label: "Action", labelAr: "إجراء" },
});
const decision = entry(3, {
  type: "decision",
  occurred: "2026-12-03T14:00:00+03:00",
  body: "go with vendor B\n",
  typeLabel: { label: "Decision", labelAr: "قرار" },
});
const status = entry(4, {
  type: "status",
  occurred: "2026-12-01T10:00:00+03:00",
  body: "Vendor slipped a week\nmore detail\n",
  typeLabel: { label: "status", labelAr: "status" },
});

const ATLAS: ProjectView = {
  project: { slug: "atlas", name: "Atlas checkout redesign", archived: false },
  status: "at-risk",
  statusEntry: status,
  loops: [
    { type: "blocker", label: "Blocker", labelAr: "عائق", count: 1 },
    { type: "action", label: "Action", labelAr: "إجراء", count: 2 },
  ],
  nextActions: [late, undated],
  decisions: [decision],
  timeline: [late, undated, decision, status],
};

function client(answers: Partial<Record<ApiMethod, (input: unknown) => Promise<unknown>>> = {}) {
  const listeners = new Map<ApiEvent, Array<(payload: unknown) => void>>();
  const all: typeof answers = {
    "app.info": async () => info,
    "shortcuts.get": async () => ({ remaps: {} }),
    "vault.status": async () => OPEN,
    "entry.preview": async () => ({ people: [], tags: [], hints: [] }),
    "entry.today": async () => ({ groups: [] }),
    "entry.vocabulary": async () => ({ projects: [], types: [], people: [] }),
    "entry.choices": async () => ({ types: [], projects: [] }),
    "project.list": async () => ({ projects: PROJECTS }),
    "project.view": async () => ATLAS,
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

const callsTo = (call: ReturnType<typeof client>["call"], method: ApiMethod) =>
  call.mock.calls.filter(([m]) => m === method).map(([, input]) => input);

/** Presses keys where focus is, one after the other, as the user would. */
async function keys(...codes: string[]) {
  for (const code of codes) {
    const key = code.startsWith("Key") ? code.slice(3).toLowerCase() : code;
    fireEvent.keyDown(document.activeElement ?? document.body, { key, code });
    await act(async () => {});
  }
}

/** Shows the app on the capture screen, then leaves the input so keys navigate. */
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

async function openPicker() {
  await keys("Escape", "KeyG", "KeyP");
  return screen.getByRole("dialog", { name: en.project.picker.title });
}

/** Alt+Enter where focus is: new project (entry.createProject). */
async function altEnter() {
  fireEvent.keyDown(document.activeElement ?? document.body, {
    key: "Enter",
    code: "Enter",
    altKey: true,
  });
  await act(async () => {});
}

const options = () => screen.getAllByRole("option").map((o) => o.textContent);

describe("filterProjects", () => {
  it("matches name, slug or alias, ignoring case, diacritics and a leading #", () => {
    const slugs = (f: string) => filterProjects(PROJECTS, f).map((p) => p.slug);
    expect(slugs("")).toEqual(["harbor", "atlas"]);
    expect(slugs("CHECK")).toEqual(["atlas"]);
    expect(slugs("#harb")).toEqual(["harbor"]);
    expect(slugs("partner")).toEqual(["harbor"]);
    expect(slugs("الدَّفع")).toEqual(["atlas"]);
    expect(slugs("nothing")).toEqual([]);
  });
});

describe("the g p picker", () => {
  it("lists the projects in the order given, each with its status, the first chosen", async () => {
    await show(client().api);
    const dialog = await openPicker();
    expect(within(dialog).getByRole("combobox")).toBe(document.activeElement);
    expect(options()).toEqual([
      "Harbor partner integration #harborNo status yet",
      "Atlas checkout redesign #atlasAt risk",
    ]);
    expect(screen.getAllByRole("option")[0]?.getAttribute("aria-selected")).toBe("true");
  });

  it("filters as you type, moves with the arrows, and Enter opens the project", async () => {
    const { api, call } = client();
    await show(api);
    const dialog = await openPicker();
    const input = within(dialog).getByRole("combobox");
    fireEvent.change(input, { target: { value: "a" } });
    await act(async () => {});
    expect(options()).toHaveLength(2);
    await keys("ArrowDown");
    expect(screen.getAllByRole("option")[1]?.getAttribute("aria-selected")).toBe("true");
    await keys("Enter");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(callsTo(call, "project.view")).toEqual([{ slug: "atlas" }]);
    expect(await screen.findByRole("heading", { name: /Atlas checkout redesign/ })).toBeTruthy();
  });

  it("says when nothing matches, and Esc closes it", async () => {
    await show(client().api);
    const dialog = await openPicker();
    fireEvent.change(within(dialog).getByRole("combobox"), { target: { value: "zzz" } });
    await act(async () => {});
    expect(dialog.textContent).toContain(en.project.picker.none);
    await keys("Escape");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Alt+Enter turns it into a new-project form with what was typed; Enter adds and opens it", async () => {
    const c = client({
      "project.add": async () => ({
        path: "projects/kestrel-ops.md",
        project: { v: 1, slug: "kestrel-ops", name: "Kestrel Ops", aliases: [] },
      }),
    });
    await show(c.api);
    const dialog = await openPicker();
    fireEvent.change(within(dialog).getByRole("combobox"), { target: { value: "Kestrel Ops" } });
    await act(async () => {});
    expect(dialog.textContent).toContain(en.project.picker.none);
    await altEnter();
    const name = within(dialog).getByLabelText(en.project.form.name) as HTMLInputElement;
    expect(document.activeElement).toBe(name);
    expect(name.value).toBe("Kestrel Ops");
    expect((within(dialog).getByLabelText(en.project.form.slug) as HTMLInputElement).value).toBe(
      "kestrel-ops",
    );
    await keys("Enter");
    expect(callsTo(c.call, "project.add")).toEqual([{ slug: "kestrel-ops", name: "Kestrel Ops" }]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(callsTo(c.call, "project.view")).toEqual([{ slug: "kestrel-ops" }]);
  });

  it("the button opens the form; an Arabic name needs a short name; Esc goes back to the list", async () => {
    const c = client();
    await show(c.api);
    const dialog = await openPicker();
    fireEvent.click(within(dialog).getByRole("button", { name: /New project/ }));
    await act(async () => {});
    const name = within(dialog).getByLabelText(en.project.form.name);
    fireEvent.change(name, { target: { value: "مشروع المرفأ" } });
    await act(async () => {});
    expect((within(dialog).getByLabelText(en.project.form.slug) as HTMLInputElement).value).toBe(
      "",
    );
    await keys("Enter");
    expect(within(dialog).getByRole("alert").textContent).toBe(en.project.form.slugMissing);
    fireEvent.change(within(dialog).getByLabelText(en.project.form.slug), {
      target: { value: "Harbor 2" },
    });
    await keys("Enter");
    expect(within(dialog).getByRole("alert").textContent).toBe(en.project.form.slugRule);
    expect(callsTo(c.call, "project.add")).toEqual([]);
    await keys("Escape");
    await act(async () => {
      await new Promise((r) => requestAnimationFrame(r));
    });
    expect(document.activeElement).toBe(within(dialog).getByRole("combobox"));
    expect(options()).toHaveLength(2);
  });

  it("keeps the form open and says why when the short name is taken", async () => {
    const c = client({
      "project.add": async () => {
        throw new NgzError("VAULT_FILE_EXISTS", "taken");
      },
    });
    await show(c.api);
    const dialog = await openPicker();
    fireEvent.change(within(dialog).getByRole("combobox"), { target: { value: "atlas" } });
    await altEnter();
    await keys("Enter");
    expect(within(dialog).getByRole("alert").textContent).toContain(en.errors.VAULT_FILE_EXISTS);
    expect(within(dialog).getByLabelText(en.project.form.name)).toBeTruthy();
  });

  it("says how to make a project when the vault has none", async () => {
    await show(client({ "project.list": async () => ({ projects: [] }) }).api);
    const dialog = await openPicker();
    expect(dialog.textContent).toContain(en.project.picker.empty);
  });
});

describe("the project screen", () => {
  async function showAtlas(c = client(), language: "en" | "ar" = "en") {
    const box = await show(c.api, language);
    await keys("Escape", "KeyG", "KeyP");
    await keys("ArrowDown", "Enter");
    await screen.findByText(/Atlas checkout redesign/);
    await act(async () => {});
    return box;
  }

  it("shows the status, its note's first line and when it was set, and counts open loops", async () => {
    await showAtlas();
    const card = document.querySelector(".project-card") as HTMLElement;
    expect(card.querySelector(".project-status")?.textContent).toBe(
      "At risk Vendor slipped a week Set Tuesday, December 1, 2026 Set status S",
    );
    expect(card.querySelector(".project-loops")?.textContent).toBe(
      "Open loops: Blocker 1 · Action 2",
    );
  });

  it("lists next actions, decisions, then the timeline by day, as one list", async () => {
    await showAtlas();
    const list = screen.getByRole("list", { name: en.project.list });
    const items = [...list.querySelectorAll(".entry-list > li")].map((li) => li.textContent);
    expect(items).toEqual([
      "Next actions",
      "Actionsend the contractOverdue, 2020-01-01",
      "Actioncall legalNo due date",
      "Last decisions",
      "Decisiongo with vendor B2026-12-03 14:00",
      "Friday, December 4, 2026",
      "Actionsend the contract09:30",
      "Actioncall legal09:30",
      "Thursday, December 3, 2026",
      "Decisiongo with vendor B14:00",
      "Tuesday, December 1, 2026",
      "statusVendor slipped a week10:00",
    ]);
    // j goes from the card into the timeline without stopping.
    await keys("KeyJ", "KeyJ", "KeyJ", "KeyJ");
    expect(document.activeElement?.getAttribute("data-row")).toBe(
      "day:2026-12-04\nentries/2026/12/e1.md",
    );
  });

  it("e opens the entry in the capture input; g c comes back with typed text kept", async () => {
    const c = client({
      "entry.read": async () => ({
        entry: { path: "entries/2026/12/e2.md", hash: "h", text: "call legal #atlas !a" },
      }),
    });
    const box = await show(c.api);
    fireEvent.change(box, { target: { value: "half a thought" } });
    await act(async () => {});
    await keys("Escape", "KeyG", "KeyP", "ArrowDown", "Enter");
    await screen.findByText(/Atlas checkout redesign/);
    await keys("KeyG", "KeyC");
    const back = (await screen.findByLabelText(en.capture.label)) as HTMLTextAreaElement;
    expect(back.value).toBe("half a thought");

    fireEvent.change(back, { target: { value: "" } });
    await keys("Escape", "KeyG", "KeyP", "ArrowDown", "Enter");
    await screen.findByText(/Atlas checkout redesign/);
    await act(async () => {});
    await keys("KeyJ", "KeyJ", "KeyE");
    const editing = (await screen.findByLabelText(en.capture.label)) as HTMLTextAreaElement;
    await act(async () => {});
    expect(callsTo(c.call, "entry.read")).toEqual([{ path: "entries/2026/12/e2.md" }]);
    expect(editing.value).toBe("call legal #atlas !a");
  });

  it("s lists the statuses, then asks for a note, and saves a status entry", async () => {
    const c = client({ "project.setStatus": async () => ({ path: "entries/x.md", entry: {} }) });
    await showAtlas(c);
    await keys("KeyS");
    const box = screen.getByRole("listbox", { name: en.project.setStatus.label });
    expect(document.activeElement).toBe(box);
    expect(
      within(box)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["1 On track", "2 At risk", "3 Blocked", "4 Paused", "5 Done"]);
    // It starts on the status now; letters stay in the box.
    expect(within(box).getByRole("option", { selected: true }).textContent).toBe("2 At risk");
    await keys("KeyJ", "ArrowDown", "Enter");
    const note = screen.getByLabelText("Blocked: why? (optional)");
    expect(document.activeElement).toBe(note);
    fireEvent.change(note, { target: { value: "  waiting on legal " } });
    await keys("Enter");
    expect(callsTo(c.call, "project.setStatus")).toEqual([
      { slug: "atlas", status: "blocked", text: "waiting on legal" },
    ]);
    expect(screen.queryByLabelText("Blocked: why? (optional)")).toBeNull();
  });

  it("picks a status by its number, even on an Arabic layout, and an empty note says the status", async () => {
    const c = client({ "project.setStatus": async () => ({ path: "entries/x.md", entry: {} }) });
    await showAtlas(c, "ar");
    await keys("KeyS");
    // The physical 5 key, whatever character the layout gives it.
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "٥", code: "Digit5" });
    await act(async () => {});
    await keys("Enter");
    expect(callsTo(c.call, "project.setStatus")).toEqual([
      { slug: "atlas", status: "done", text: "الحالة: منجَز" },
    ]);
  });

  it("Esc closes the box without saving, and the button opens it too", async () => {
    const c = client();
    await showAtlas(c);
    await keys("KeyJ");
    const row = document.activeElement;
    await keys("KeyS", "Escape");
    expect(screen.queryByRole("listbox", { name: en.project.setStatus.label })).toBeNull();
    expect(document.activeElement).toBe(row);
    await keys("KeyS", "Enter", "Escape");
    expect(screen.queryByLabelText("At risk: why? (optional)")).toBeNull();
    expect(callsTo(c.call, "project.setStatus")).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: /Set status/ }));
    await act(async () => {});
    expect(screen.getByRole("listbox", { name: en.project.setStatus.label })).toBeTruthy();
  });

  it("keeps the box open and says why when saving fails", async () => {
    const c = client({
      "project.setStatus": async () => {
        throw new NgzError("VAULT_FILE_NOT_FOUND", "gone");
      },
    });
    await showAtlas(c);
    await keys("KeyS", "Enter", "Enter");
    expect(screen.getByLabelText("At risk: why? (optional)")).toBeTruthy();
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("r renames: a new name alone is saved at once", async () => {
    const c = client({
      "project.rename": async () => ({
        path: "projects/atlas.md",
        project: { v: 1, slug: "atlas", name: "Atlas v2" },
        entries: 0,
      }),
    });
    await showAtlas(c);
    await keys("KeyR");
    const name = screen.getByLabelText(en.project.form.name) as HTMLInputElement;
    expect(document.activeElement).toBe(name);
    expect(name.value).toBe("Atlas checkout redesign");
    expect((screen.getByLabelText(en.project.form.slug) as HTMLInputElement).value).toBe("atlas");
    fireEvent.change(name, { target: { value: "Atlas v2" } });
    // The short name does not follow the name when renaming.
    expect((screen.getByLabelText(en.project.form.slug) as HTMLInputElement).value).toBe("atlas");
    await keys("Enter");
    expect(callsTo(c.call, "project.rename")).toEqual([
      { slug: "atlas", name: "Atlas v2", newSlug: "atlas" },
    ]);
    expect(screen.queryByLabelText(en.project.form.name)).toBeNull();
  });

  it("a new short name asks first, with the entries to rewrite; then the screen follows it", async () => {
    const c = client({
      "project.rename": async () => ({
        path: "projects/orion.md",
        project: { v: 1, slug: "orion", name: "Atlas checkout redesign", aliases: ["atlas"] },
        entries: 4,
      }),
    });
    await showAtlas(c);
    fireEvent.click(screen.getByRole("button", { name: /Rename/ }));
    await act(async () => {});
    fireEvent.change(screen.getByLabelText(en.project.form.slug), { target: { value: "orion" } });
    await keys("Enter");
    const question = screen.getByRole("alert");
    expect(question.textContent).toContain("Entries to rewrite: 4.");
    expect(question.textContent).toContain("#atlas → #orion");
    expect(callsTo(c.call, "project.rename")).toEqual([]);
    // Esc goes back to the fields, with what was typed.
    await keys("Escape");
    const slugField = screen.getByLabelText(en.project.form.slug) as HTMLInputElement;
    expect(slugField.value).toBe("orion");
    expect(document.activeElement).toBe(slugField);
    await keys("Enter");
    expect(document.activeElement).toBe(
      within(screen.getByRole("alert")).getByRole("button", { name: /Rename/ }),
    );
    await keys("Enter");
    expect(callsTo(c.call, "project.rename")).toEqual([
      { slug: "atlas", name: "Atlas checkout redesign", newSlug: "orion" },
    ]);
    expect(callsTo(c.call, "project.view").at(-1)).toEqual({ slug: "orion" });
  });

  it("goes back to the fields and says why when the rename fails", async () => {
    const c = client({
      "project.rename": async () => {
        throw new NgzError("VAULT_FILE_EXISTS", "taken");
      },
    });
    await showAtlas(c);
    await keys("KeyR");
    fireEvent.change(screen.getByLabelText(en.project.form.slug), { target: { value: "harbor" } });
    await keys("Enter", "Enter");
    expect(document.activeElement).toBe(screen.getByLabelText(en.project.form.slug));
    expect(screen.getByRole("alert").textContent).toContain(en.errors.VAULT_FILE_EXISTS);
  });

  it("reads the project again when the vault changes", async () => {
    const c = client();
    await showAtlas(c);
    const before = callsTo(c.call, "project.view").length;
    await c.emit("vault.changed", { paths: ["entries/2026/12/x.md"] });
    expect(callsTo(c.call, "project.view").length).toBe(before + 1);
  });

  it("says when the project is gone, and how to pick another", async () => {
    const c = client({
      "project.view": async () => {
        throw new NgzError("VAULT_FILE_NOT_FOUND", "gone");
      },
    });
    await show(c.api);
    await keys("Escape", "KeyG", "KeyP", "Enter");
    expect((await screen.findByRole("status")).textContent).toBe(en.project.gone);
  });

  it("shows a project with nothing logged", async () => {
    const empty: ProjectView = {
      ...ATLAS,
      status: "unset",
      loops: [],
      nextActions: [],
      decisions: [],
      timeline: [],
    };
    const { statusEntry: _, ...view } = empty;
    await showAtlas(client({ "project.view": async () => view }));
    const card = document.querySelector(".project-card") as HTMLElement;
    expect(card.querySelector(".project-status")?.textContent).toBe("No status yet Set status S");
    expect(card.textContent).toContain(en.project.noLoops);
    expect(screen.getByText(en.project.empty)).toBeTruthy();
  });

  it("speaks Arabic, with Western digits", async () => {
    await showAtlas(client(), "ar");
    const card = document.querySelector(".project-card") as HTMLElement;
    expect(card.querySelector(".project-status-value")?.textContent).toBe("معرّض للخطر");
    expect(card.querySelector(".project-loops")?.textContent).toBe(
      "المسائل المفتوحة: عائق 1 · إجراء 2",
    );
    expect(screen.getByText(ar.project.nextActions)).toBeTruthy();
  });
});

describe("the screen bar", () => {
  it("shows the way to each screen with its keys, and works with a click", async () => {
    await show(client().api);
    const nav = screen.getByRole("navigation", { name: en.nav.label });
    const capture = within(nav).getByRole("button", { name: /Capture/ });
    const projects = within(nav).getByRole("button", { name: /Projects/ });
    expect(capture.getAttribute("aria-current")).toBe("page");
    expect(capture.textContent).toContain("G");
    fireEvent.click(projects);
    await act(async () => {});
    await keys("ArrowDown", "Enter");
    await screen.findByText(/Atlas checkout redesign/);
    expect(projects.getAttribute("aria-current")).toBe("page");
    fireEvent.click(capture);
    expect(await screen.findByLabelText(en.capture.label)).toBeTruthy();
    expect(capture.getAttribute("aria-current")).toBe("page");
  });
});
