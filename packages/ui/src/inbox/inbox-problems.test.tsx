// @vitest-environment jsdom
// The Inbox (`g i`), Problems (`g x`) and the top bar's count and warning (ADR-0028 §2, §3)
// through the whole App, with a fake bridge. The service's own tests check what the vault
// holds. Nothing here uses AI, so this is the AI-off path.
import type {
  ApiEvent,
  ApiMethod,
  ApiOutput,
  Problem,
  TodayEntry,
  VaultStatus,
} from "@ngz/contracts";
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

const INBOX: TodayEntry[] = [
  entry(1, { body: "call the vendor back\n" }),
  entry(2, { occurred: "2026-12-01T11:00:00+03:00", body: "مراجعة العقد\n" }),
];

const PROBLEMS: Problem[] = [
  {
    path: "entries/2026/12/broken.md",
    code: "YAML_INVALID",
    message: "Nested mappings are not allowed at line 3",
  },
  { path: "entries/2026/12/e9.md", code: "TYPE_UNKNOWN", message: "type 'memo' is not defined" },
];

interface Vault {
  inbox: TodayEntry[];
  problems: Problem[];
}

/** A fake bridge over a vault that the test can change. */
function client(vault: Vault = { inbox: INBOX, problems: PROBLEMS }, revealFails = false) {
  const listeners = new Map<ApiEvent, Array<(payload: unknown) => void>>();
  const answers: Partial<Record<ApiMethod, (input: unknown) => Promise<unknown>>> = {
    "app.info": async () => info,
    "shortcuts.get": async () => ({ remaps: {} }),
    "vault.status": async () => OPEN,
    "entry.preview": async () => ({ people: [], tags: [], hints: [] }),
    "entry.today": async () => ({ groups: [] }),
    "entry.vocabulary": async () => ({ projects: [], types: [], people: [] }),
    "entry.choices": async () => ({
      types: [],
      projects: [{ slug: "atlas", name: "Atlas launch" }],
    }),
    "vault.counts": async (): Promise<ApiOutput<"vault.counts">> => ({
      inbox: vault.inbox.length,
      problems: vault.problems.length,
    }),
    "inbox.view": async () => ({ entries: vault.inbox }),
    "problems.list": async () => ({ problems: vault.problems }),
    "problems.reveal": async () => {
      if (revealFails) throw new Error("no");
      return {};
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
  return { api, call, emit, vault };
}

/** Presses keys where focus is, one after the other, as the user would. */
async function keys(...codes: string[]) {
  for (const code of codes) {
    const key = code.startsWith("Key") ? code.slice(3).toLowerCase() : code;
    fireEvent.keyDown(document.activeElement ?? document.body, { key, code });
    await act(async () => {});
  }
}

/** Shows the app and leaves the capture input, so keys go to the app. */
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
  await keys("Escape");
}

const nav = () => within(screen.getByRole("navigation"));
const entryRows = () => screen.getAllByRole("listitem").filter((li) => li.dataset.kind === "entry");
const bodies = () => entryRows().map((r) => r.querySelector(".entry-row-body")?.textContent);
const problemRows = () => document.querySelectorAll<HTMLElement>(".problem-row");

describe("the top bar", () => {
  it("counts the Inbox and warns of Problems only while there are some", async () => {
    const { api, emit, vault } = client();
    await showApp(api);
    expect(nav().getByRole("button", { name: /Inbox/ }).textContent).toContain("2 waiting");
    const warning = nav().getByRole("button", { name: /Problems/ });
    expect(warning.textContent).toContain("Problems: 2");
    expect(warning.className).toBe("nav-warning");

    vault.inbox = [];
    vault.problems = [];
    await emit("vault.changed", { paths: ["entries/2026/12/e1.md"] });
    expect(nav().getByRole("button", { name: /Inbox/ }).textContent).not.toContain("waiting");
    expect(nav().queryByRole("button", { name: /Problems/ })).toBeNull();
  });
});

describe("the Inbox", () => {
  it("g i shows entries with no project by day, with how to give one a project", async () => {
    const { api } = client();
    await showApp(api);
    await keys("KeyG", "KeyI");
    expect(screen.getByRole("heading", { level: 2, name: "Inbox" })).toBeTruthy();
    expect(nav().getByRole("button", { name: /Inbox/ })).toHaveProperty("ariaCurrent", "page");
    expect(bodies()).toEqual(["call the vendor back", "مراجعة العقد"]);
    expect(screen.getByText(en.inbox.help, { exact: false }).textContent).toContain("P");
  });

  it("p on an entry offers the projects, and the list follows the vault", async () => {
    const { api, call, emit, vault } = client();
    await showApp(api);
    await keys("KeyG", "KeyI", "KeyJ", "KeyP");
    expect(screen.getByText("Atlas launch")).toBeTruthy();
    expect(call.mock.calls.some(([m]) => m === "entry.choices")).toBe(true);

    // Once it has a project the vault changes, and it leaves the Inbox.
    vault.inbox = [INBOX[1] as TodayEntry];
    await emit("vault.changed", { paths: ["entries/2026/12/e1.md"] });
    expect(bodies()).toEqual(["مراجعة العقد"]);
  });

  it("says so when nothing is waiting", async () => {
    const { api } = client({ inbox: [], problems: [] });
    await showApp(api);
    await keys("KeyG", "KeyI");
    expect(screen.getByText(en.inbox.empty)).toBeTruthy();
  });
});

describe("Problems", () => {
  it("g x lists each file with a plain reason and the parser's words", async () => {
    const { api } = client();
    await showApp(api);
    await keys("KeyG", "KeyX");
    expect(screen.getByRole("heading", { level: 2, name: "Problems" })).toBeTruthy();
    const [broken, flagged] = problemRows();
    expect(broken?.querySelector(".problem-path")?.textContent).toBe("entries/2026/12/broken.md");
    expect(broken?.querySelector(".problem-path")?.getAttribute("dir")).toBe("ltr");
    expect(broken?.textContent).toContain(en.problems.codes.YAML_INVALID);
    expect(broken?.textContent).toContain(en.problems.unusable);
    expect(broken?.textContent).toContain("Nested mappings are not allowed at line 3");
    expect(flagged?.textContent).toContain(en.problems.codes.TYPE_UNKNOWN);
    expect(flagged?.textContent).toContain(en.problems.flagged);
  });

  it("j moves between files and o shows the one chosen in its folder", async () => {
    const { api, call } = client();
    await showApp(api);
    await keys("KeyG", "KeyX", "KeyJ", "KeyJ", "KeyO");
    expect((document.activeElement as HTMLElement | null)?.dataset.path).toBe(
      "entries/2026/12/e9.md",
    );
    expect(call).toHaveBeenCalledWith("problems.reveal", { path: "entries/2026/12/e9.md" });
  });

  it("the row's button shows its file too, and a failure says why", async () => {
    const { api, call } = client(undefined, true);
    await showApp(api);
    await keys("KeyG", "KeyX");
    const [first] = problemRows();
    fireEvent.click(within(first as HTMLElement).getByRole("button", { name: /Show in folder/ }));
    await act(async () => {});
    expect(call).toHaveBeenCalledWith("problems.reveal", { path: "entries/2026/12/broken.md" });
    expect(screen.getByRole("alert").textContent).toContain("API_FAILED");
  });

  it("says so when there are none, and a fixed file leaves the list", async () => {
    const { api, emit, vault } = client();
    await showApp(api);
    await keys("KeyG", "KeyX");
    expect(problemRows()).toHaveLength(2);
    vault.problems = [];
    await emit("vault.changed", { paths: ["entries/2026/12/broken.md"] });
    expect(screen.getByText(en.problems.empty)).toBeTruthy();
    // The button stays while the screen is shown, so the bar says where you are.
    expect(nav().getByRole("button", { name: /Problems/ })).toHaveProperty("ariaCurrent", "page");
  });

  it("works in Arabic, the parser's words kept left to right", async () => {
    const { api } = client();
    await showApp(api, "ar");
    expect(nav().getByRole("button", { name: /الوارد/ }).textContent).toContain(
      "بانتظار التصنيف: 2",
    );
    await keys("KeyG", "KeyX");
    expect(screen.getByRole("heading", { level: 2, name: ar.problems.title })).toBeTruthy();
    const [broken] = problemRows();
    expect(broken?.textContent).toContain(ar.problems.codes.YAML_INVALID);
    expect(broken?.querySelector(".problem-detail bdi")?.getAttribute("dir")).toBe("ltr");
  });
});
