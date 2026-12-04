// @vitest-environment jsdom
// The first run through the whole App, with a fake bridge: welcome, projects, first entry.
import { type ApiEvent, type ApiMethod, NgzError, type VaultStatus } from "@ngz/contracts";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../api/client.js";
import { App } from "../app.js";
import { ar } from "../i18n/ar.js";
import { en } from "../i18n/en.js";
import { createI18n } from "../i18n/i18n.js";

afterEach(cleanup);

type Answer = (input: unknown) => Promise<unknown>;
type Answers = Partial<Record<ApiMethod, Answer>>;

const OPEN: VaultStatus = { state: "open", path: "/home/u/NGZ", from: "settings" };
const info = { version: "1.2.3", platform: "linux", sqlite: { version: "3.50.0", fts5: true } };

function client(status: VaultStatus, answers: Answers) {
  const listeners = new Map<ApiEvent, Array<(payload: unknown) => void>>();
  const all: Answers = {
    "app.info": async () => info,
    "shortcuts.get": async () => ({ remaps: {} }),
    "vault.status": async () => status,
    "settings.set": async (input) => input,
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

function show(api: ApiClient, language: "en" | "ar" = "en") {
  const i18n = createI18n(language, document);
  render(
    <I18nextProvider i18n={i18n}>
      <App api={api} mac={false} />
    </I18nextProvider>,
  );
  return i18n;
}

/**
 * Waits for what `found` finds, then lets React finish: a screen's effects (its shortcut
 * handlers, the focus) run just after it appears, and a key pressed before then would be lost.
 */
async function shown<T>(found: Promise<T>): Promise<T> {
  const value = await found;
  await act(async () => {});
  return value;
}

const opened = async () => ({ outcome: "opened", status: OPEN });

// Keys by physical position; `key` is what an Arabic layout would type, to show it is ignored.
const ctrlO = () => fireEvent.keyDown(window, { code: "KeyO", key: "خ", ctrlKey: true });
const ctrlN = () => fireEvent.keyDown(window, { code: "KeyN", key: "ى", ctrlKey: true });
const next = (on: Element | Window = document.activeElement ?? window) =>
  fireEvent.keyDown(on, { code: "Enter", key: "Enter", ctrlKey: true, shiftKey: true });
const enter = (on: Element) => fireEvent.keyDown(on, { code: "Enter", key: "Enter" });

const nameInputs = () => screen.getAllByLabelText(en.firstRun.projects.name) as HTMLInputElement[];
const slugInputs = () => screen.getAllByLabelText(en.firstRun.projects.slug) as HTMLInputElement[];
const type = (input: HTMLInputElement, value: string) =>
  fireEvent.change(input, { target: { value } });

describe("welcome", () => {
  it("opens an existing vault with Ctrl+O and goes straight to the app", async () => {
    const { api, call } = client({ state: "none" }, { "vault.open": opened });
    show(api);
    await shown(screen.findByText(en.firstRun.welcome.intro));
    ctrlO();
    expect(await shown(screen.findByText("1.2.3"))).toBeTruthy();
    expect(call).toHaveBeenCalledWith("vault.open", {
      dialogTitle: en.firstRun.welcome.openDialog,
    });
    expect(screen.queryByText(en.firstRun.projects.title)).toBeNull();
  });

  it("changes nothing when the dialog is cancelled", async () => {
    const { api } = client(
      { state: "none" },
      { "vault.open": async () => ({ outcome: "cancelled" }) },
    );
    show(api);
    fireEvent.click(await shown(screen.findByRole("button", { name: /Open a vault/ })));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Open a vault/ }).hasAttribute("disabled")).toBe(
        false,
      ),
    );
    expect(screen.getByText(en.firstRun.welcome.intro)).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("offers to make an empty folder that isn't a vault into one", async () => {
    const { api, call } = client(
      { state: "none" },
      {
        "vault.open": async () => ({ outcome: "not-a-vault", path: "/home/u/Empty", empty: true }),
        "vault.create": opened,
      },
    );
    show(api);
    await shown(screen.findByText(en.firstRun.welcome.intro));
    ctrlO();
    const notice = await shown(screen.findByRole("status"));
    expect(notice.textContent).toContain(en.firstRun.welcome.emptyCanCreate);
    expect(notice.querySelector("bdi.path")?.textContent).toBe("/home/u/Empty");
    expect(screen.getByRole("button", { name: /Make a vault here/ })).toBeTruthy();
    ctrlN();
    expect(await shown(screen.findByText(en.firstRun.projects.title))).toBeTruthy();
    expect(call).toHaveBeenCalledWith("vault.create", {
      folder: "last-picked",
      dialogTitle: en.firstRun.welcome.createDialog,
    });
  });

  it("asks for an empty folder when the one picked has other files", async () => {
    const { api, call } = client(
      { state: "none" },
      {
        "vault.open": async () => ({ outcome: "not-a-vault", path: "/home/u/Docs", empty: false }),
        "vault.create": () => Promise.reject(new NgzError("VAULT_FOLDER_NOT_EMPTY", "x")),
      },
    );
    show(api);
    await shown(screen.findByText(en.firstRun.welcome.intro));
    ctrlO();
    expect((await shown(screen.findByRole("status"))).textContent).toContain(
      en.firstRun.welcome.notEmpty,
    );
    fireEvent.click(screen.getByRole("button", { name: /Make a new vault/ }));
    const alert = await shown(screen.findByRole("alert"));
    expect(alert.textContent).toContain(en.errors.VAULT_FOLDER_NOT_EMPTY);
    expect(alert.querySelector("bdi")?.textContent).toBe("VAULT_FOLDER_NOT_EMPTY");
    expect(call).toHaveBeenCalledWith("vault.create", {
      folder: "pick",
      dialogTitle: en.firstRun.welcome.createDialog,
    });
  });

  it.each([
    ["en", en],
    ["ar", ar],
  ] as const)("says why the remembered vault didn't open, in %s", async (lng, s) => {
    const { api } = client(
      {
        state: "failed",
        path: "E:\\NGZ",
        from: "settings",
        code: "VAULT_NOT_FOUND",
        message: "no ngz.yaml",
      },
      {},
    );
    show(api, lng);
    const notice = await shown(screen.findByRole("status"));
    expect(notice.textContent).toContain(s.firstRun.welcome.failed);
    expect(notice.querySelector("bdi.path")?.textContent).toBe("E:\\NGZ");
    expect(notice.textContent).toContain(s.errors.VAULT_NOT_FOUND);
    expect(notice.textContent).toContain(s.firstRun.welcome.failedHelp);
    expect(document.documentElement.dir).toBe(lng === "ar" ? "rtl" : "ltr");
    // Keys on the buttons keep their English names, left to right.
    const create = screen.getByRole("button", { name: new RegExp(s.firstRun.welcome.create) });
    expect(create.querySelector(".chord")?.textContent).toBe("Ctrl+N");
    expect(create.querySelector(".chord")?.getAttribute("dir")).toBe("ltr");
  });

  it("switches the language on the welcome screen", async () => {
    const { api } = client({ state: "none" }, {});
    const i18n = show(api);
    await shown(screen.findByText(en.firstRun.welcome.intro));
    fireEvent.keyDown(window, { code: "KeyL", key: "م", ctrlKey: true, shiftKey: true });
    expect(await shown(screen.findByText(ar.firstRun.welcome.intro))).toBeTruthy();
    expect(i18n.language).toBe("ar");
  });
});

/** Starts at the projects step: a new vault was just made. */
async function atProjects(answers: Answers) {
  const bridge = client({ state: "none" }, { "vault.create": opened, ...answers });
  show(bridge.api);
  await shown(screen.findByText(en.firstRun.welcome.intro));
  ctrlN();
  await shown(screen.findByText(en.firstRun.projects.title));
  return bridge;
}

describe("projects step", () => {
  it("fills in the short name, adds a row as you go, and saves each project", async () => {
    const { call } = await atProjects({
      "project.add": async (input) => ({ path: "p", project: input }),
      "entry.capture": async () => ({}),
    });
    expect(document.activeElement).toBe(nameInputs()[0]);
    type(nameInputs()[0] as HTMLInputElement, "Atlas launch");
    expect(slugInputs()[0]?.value).toBe("atlas-launch");
    expect(nameInputs()).toHaveLength(2);
    enter(nameInputs()[0] as HTMLInputElement);
    expect(document.activeElement).toBe(nameInputs()[1]);
    // An Arabic name leaves the short name for the user to type.
    type(nameInputs()[1] as HTMLInputElement, "الميزانية");
    expect(slugInputs()[1]?.value).toBe("");
    type(slugInputs()[1] as HTMLInputElement, "budget");
    // Editing the name no longer changes a short name the user typed.
    type(nameInputs()[1] as HTMLInputElement, "ميزانية 2027");
    expect(slugInputs()[1]?.value).toBe("budget");
    next();
    await shown(screen.findByText(en.firstRun.entry.title));
    expect(call).toHaveBeenCalledWith("project.add", {
      slug: "atlas-launch",
      name: "Atlas launch",
    });
    expect(call).toHaveBeenCalledWith("project.add", { slug: "budget", name: "ميزانية 2027" });
    expect((screen.getByLabelText(en.firstRun.entry.label) as HTMLInputElement).value).toBe(
      "#atlas-launch !d launch moves to March",
    );
  });

  it("names the step Skip until something is typed, and Skip saves nothing", async () => {
    const { call } = await atProjects({});
    const button = screen.getByRole("button", { name: /Skip/ });
    type(nameInputs()[0] as HTMLInputElement, "Atlas");
    expect(button.textContent).toContain(en.firstRun.projects.continue);
    type(nameInputs()[0] as HTMLInputElement, "");
    fireEvent.click(screen.getByRole("button", { name: /Skip/ }));
    await shown(screen.findByText(en.firstRun.entry.title));
    expect(call).not.toHaveBeenCalledWith("project.add", expect.anything());
    expect((screen.getByLabelText(en.firstRun.entry.label) as HTMLInputElement).value).toBe(
      "!d launch moves to March",
    );
  });

  it("explains short names it can't use, and saves nothing until they're fixed", async () => {
    const { call } = await atProjects({});
    type(nameInputs()[0] as HTMLInputElement, "أطلس");
    type(nameInputs()[1] as HTMLInputElement, "Atlas");
    type(nameInputs()[2] as HTMLInputElement, "Two");
    type(slugInputs()[2] as HTMLInputElement, "atlas");
    type(nameInputs()[3] as HTMLInputElement, "Bad");
    type(slugInputs()[3] as HTMLInputElement, "Bad Slug");
    next();
    const alerts = (await shown(screen.findAllByRole("alert"))).map((a) => a.textContent);
    expect(alerts).toEqual([
      en.firstRun.projects.slugMissing,
      en.firstRun.projects.slugTwice,
      en.firstRun.projects.slugTwice,
      en.firstRun.projects.slugRule,
    ]);
    expect(slugInputs()[0]?.getAttribute("aria-invalid")).toBe("true");
    expect(call).not.toHaveBeenCalledWith("project.add", expect.anything());
  });

  it("keeps saved projects when another fails, and saves only the rest on retry", async () => {
    const add = vi.fn(async (input: unknown) => {
      if ((input as { slug: string }).slug === "taken") {
        throw new NgzError("VAULT_FILE_EXISTS", "taken");
      }
      return { path: "p", project: input };
    });
    await atProjects({ "project.add": add });
    type(nameInputs()[0] as HTMLInputElement, "Atlas");
    type(nameInputs()[1] as HTMLInputElement, "Taken");
    next();
    const alert = await shown(screen.findByRole("alert"));
    expect(alert.textContent).toContain(en.errors.VAULT_FILE_EXISTS);
    expect(screen.getByText(en.firstRun.projects.saved)).toBeTruthy();
    expect(nameInputs()[0]?.readOnly).toBe(true);
    type(slugInputs()[1] as HTMLInputElement, "taken-2");
    next();
    await shown(screen.findByText(en.firstRun.entry.title));
    expect(add.mock.calls.map(([i]) => (i as { slug: string }).slug)).toEqual([
      "atlas",
      "taken",
      "taken-2",
    ]);
  });

  it("isn't cut short when the new vault's switched event arrives", async () => {
    const { emit } = await atProjects({});
    act(() => emit("vault.switched", OPEN));
    expect(screen.getByText(en.firstRun.projects.title)).toBeTruthy();
    expect(screen.queryByText("1.2.3")).toBeNull();
  });
});

describe("first entry", () => {
  it("saves the suggested entry with Enter, then continues to the app", async () => {
    const { call } = await atProjects({
      "entry.capture": async () => ({ path: "entries/2026/12/x.md" }),
    });
    next();
    const input = (await shown(
      screen.findByLabelText(en.firstRun.entry.label),
    )) as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    type(input, "!d go with option B");
    enter(input);
    const saved = await shown(screen.findByRole("status"));
    expect(saved.querySelector("bdi.path")?.textContent).toBe("entries/2026/12/x.md");
    expect(call).toHaveBeenCalledWith("entry.capture", { text: "!d go with option B" });
    expect(document.activeElement?.textContent).toContain(en.firstRun.entry.continue);
    next();
    expect(await shown(screen.findByText("1.2.3"))).toBeTruthy();
  });

  it("can be skipped", async () => {
    const { call } = await atProjects({});
    next();
    await shown(screen.findByText(en.firstRun.entry.title));
    next();
    expect(await shown(screen.findByText("1.2.3"))).toBeTruthy();
    expect(call).not.toHaveBeenCalledWith("entry.capture", expect.anything());
  });

  it("says why an entry wasn't saved, and stays", async () => {
    await atProjects({
      "entry.capture": () => Promise.reject(new NgzError("VAULT_WRITE_FAILED", "disk full")),
    });
    next();
    enter(await shown(screen.findByLabelText(en.firstRun.entry.label)));
    const alert = await shown(screen.findByRole("alert"));
    expect(alert.textContent).toContain(en.errors.VAULT_WRITE_FAILED);
    expect(screen.getByText(en.firstRun.entry.title)).toBeTruthy();
  });

  it("suggests the entry with Arabic words and Latin tokens, in Arabic", async () => {
    const bridge = client({ state: "none" }, { "vault.create": opened });
    show(bridge.api, "ar");
    await shown(screen.findByText(ar.firstRun.welcome.intro));
    ctrlN();
    await shown(screen.findByText(ar.firstRun.projects.title));
    next();
    const input = (await shown(
      screen.findByLabelText(ar.firstRun.entry.label),
    )) as HTMLInputElement;
    expect(input.value).toBe(`!d ${ar.firstRun.entry.example}`);
    expect(input.getAttribute("dir")).toBe("auto");
  });
});

describe("app with a vault open", () => {
  it("skips the first run", async () => {
    show(client(OPEN, {}).api);
    expect(await shown(screen.findByText("1.2.3"))).toBeTruthy();
    expect(screen.queryByText(en.firstRun.welcome.intro)).toBeNull();
  });

  it("reads the shortcut remaps again when another vault opens", async () => {
    const { api, call, emit } = client(OPEN, {});
    show(api);
    await shown(screen.findByText("1.2.3"));
    const before = call.mock.calls.filter(([m]) => m === "shortcuts.get").length;
    act(() => emit("vault.switched", OPEN));
    await waitFor(() =>
      expect(call.mock.calls.filter(([m]) => m === "shortcuts.get").length).toBe(before + 1),
    );
  });
});
