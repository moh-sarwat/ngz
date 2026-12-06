import { EVENT_CHANNEL, NgzError } from "@ngz/contracts";
import { describe, expect, it, vi } from "vitest";
import { type ApiHandlers, type CallContext, handleCall, sendEvent } from "./ipc.js";
import { APP_ENTRY_URL, APP_ORIGIN } from "./security.js";

const info = { version: "1.2.3", platform: "linux", sqlite: { version: "3.50.0", fts5: true } };

function setup(run: ApiHandlers["app.info"] = () => info) {
  const handlers: ApiHandlers = {
    "app.info": vi.fn(run),
    "app.quit": vi.fn(() => ({})),
    "settings.get": vi.fn(() => ({ language: "en" as const })),
    "settings.set": vi.fn(() => ({ language: "en" as const })),
    "backup.status": vi.fn(() => ({ state: "off" as const })),
    "backup.set": vi.fn(() => ({ state: "off" as const })),
    "shortcuts.get": vi.fn(() => ({ remaps: {}, quickCapture: "on" as const })),
    "quick.close": vi.fn(() => ({})),
    "quick.fit": vi.fn(() => ({})),
    "vault.status": vi.fn(() => ({ state: "none" as const })),
    "vault.open": vi.fn(() => ({ outcome: "cancelled" as const })),
    "vault.create": vi.fn(() => ({ outcome: "cancelled" as const })),
    "project.add": vi.fn(() => {
      throw new NgzError("VAULT_NOT_OPEN", "no vault is open");
    }),
    "project.list": vi.fn(() => ({ projects: [] })),
    "project.view": vi.fn(() => {
      throw new NgzError("VAULT_FILE_NOT_FOUND", "gone");
    }),
    "timeline.view": vi.fn(() => ({ entries: [] })),
    "search.run": vi.fn(() => ({ entries: [], total: 0, unreadable: 0 })),
    "vault.counts": vi.fn(() => ({ inbox: 0, problems: 0 })),
    "inbox.view": vi.fn(() => ({ entries: [] })),
    "problems.list": vi.fn(() => ({ problems: [] })),
    "problems.reveal": vi.fn(() => ({})),
    "project.setStatus": vi.fn(() => {
      throw new NgzError("VAULT_FILE_NOT_FOUND", "gone");
    }),
    "project.rename": vi.fn(() => {
      throw new NgzError("VAULT_FILE_NOT_FOUND", "gone");
    }),
    "entry.capture": vi.fn(() => {
      throw new NgzError("VAULT_NOT_OPEN", "no vault is open");
    }),
    "entry.preview": vi.fn(() => ({ people: [], tags: [], hints: [] })),
    "entry.today": vi.fn(() => ({ groups: [] })),
    "entry.latest": vi.fn(() => ({})),
    "entry.read": vi.fn(() => {
      throw new NgzError("VAULT_FILE_NOT_FOUND", "gone");
    }),
    "entry.choices": vi.fn(() => ({ types: [], projects: [] })),
    "entry.vocabulary": vi.fn(() => ({ types: [], projects: [], people: [] })),
    "entry.readDate": vi.fn(() => ({})),
    "entry.change": vi.fn(() => {
      throw new NgzError("VAULT_FILE_NOT_FOUND", "gone");
    }),
    "entry.resolve": vi.fn(() => {
      throw new NgzError("VAULT_FILE_NOT_FOUND", "gone");
    }),
    "entry.update": vi.fn(() => {
      throw new NgzError("VAULT_FILE_CHANGED", "changed");
    }),
    "entry.trash": vi.fn(() => {
      throw new NgzError("VAULT_FILE_NOT_FOUND", "gone");
    }),
    "entry.undo": vi.fn(() => ({})),
  };
  const log = vi.fn<CallContext["log"]>();
  const context: CallContext = { senderUrl: APP_ENTRY_URL, origin: APP_ORIGIN, log };
  return { handlers, log, context };
}

describe("handleCall", () => {
  it("runs a valid call and returns its value", async () => {
    const { handlers, context } = setup();
    expect(await handleCall(handlers, "app.info", {}, context)).toEqual({ ok: true, value: info });
    expect(handlers["app.info"]).toHaveBeenCalledWith({});
  });

  it("refuses calls from any page but the app's own", async () => {
    const { handlers, context } = setup();
    for (const senderUrl of [undefined, "https://example.com/", "file:///C:/x.html", ""]) {
      const result = await handleCall(handlers, "app.info", {}, { ...context, senderUrl });
      expect(result).toMatchObject({ ok: false, error: { code: "API_SENDER_REFUSED" } });
    }
    expect(handlers["app.info"]).not.toHaveBeenCalled();
  });

  it("accepts calls from the dev server when that is the origin", async () => {
    const { handlers, context } = setup();
    const dev = {
      ...context,
      origin: "http://localhost:5173",
      senderUrl: "http://localhost:5173/",
    };
    expect(await handleCall(handlers, "app.info", {}, dev)).toMatchObject({ ok: true });
  });

  it("refuses names that are not calls, including inherited properties", async () => {
    const { handlers, context } = setup();
    for (const method of ["vault.delete", "toString", "__proto__", 42, undefined]) {
      const result = await handleCall(handlers, method, {}, context);
      expect(result).toMatchObject({ ok: false, error: { code: "API_UNKNOWN_CALL" } });
    }
  });

  it("refuses input that breaks the call's schema, without running it", async () => {
    const { handlers, context } = setup();
    for (const input of [undefined, null, "x", [], { extra: 1 }]) {
      const result = await handleCall(handlers, "app.info", input, context);
      expect(result).toMatchObject({ ok: false, error: { code: "API_INPUT_INVALID" } });
    }
    expect(handlers["app.info"]).not.toHaveBeenCalled();
  });

  it("passes an NgzError's code on to the UI", async () => {
    const { handlers, context, log } = setup(() => {
      throw new NgzError("VAULT_NOT_FOUND", "no ngz.yaml");
    });
    expect(await handleCall(handlers, "app.info", {}, context)).toEqual({
      ok: false,
      error: { code: "VAULT_NOT_FOUND", message: "no ngz.yaml" },
    });
    expect(log).not.toHaveBeenCalled();
  });

  it("refuses to capture a line with no text, without reaching the vault", async () => {
    const { handlers, context } = setup();
    for (const input of [{ text: "" }, { text: " \n\t" }, { text: 3 }, {}]) {
      const result = await handleCall(handlers, "entry.capture", input, context);
      expect(result).toMatchObject({ ok: false, error: { code: "API_INPUT_INVALID" } });
    }
    expect(handlers["entry.capture"]).not.toHaveBeenCalled();
    expect(await handleCall(handlers, "entry.capture", { text: "hi" }, context)).toMatchObject({
      ok: false,
      error: { code: "VAULT_NOT_OPEN" },
    });
  });

  it("refuses a preview whose text is not a string, or too long", async () => {
    const { handlers, context } = setup();
    for (const input of [{ text: 3 }, {}, { text: "x".repeat(100_001) }]) {
      const result = await handleCall(handlers, "entry.preview", input, context);
      expect(result).toMatchObject({ ok: false, error: { code: "API_INPUT_INVALID" } });
    }
    expect(handlers["entry.preview"]).not.toHaveBeenCalled();
    expect(await handleCall(handlers, "entry.preview", { text: "" }, context)).toEqual({
      ok: true,
      value: { people: [], tags: [], hints: [] },
    });
  });

  it("refuses a search that is not a string, too long, or has extra fields", async () => {
    const { handlers, context } = setup();
    for (const input of [{ query: 3 }, {}, { query: "x".repeat(501) }, { query: "a", n: 1 }]) {
      const result = await handleCall(handlers, "search.run", input, context);
      expect(result).toMatchObject({ ok: false, error: { code: "API_INPUT_INVALID" } });
    }
    expect(handlers["search.run"]).not.toHaveBeenCalled();
  });

  it("refuses a reveal with no path, a long one, or extra fields", async () => {
    const { handlers, context } = setup();
    for (const input of [{}, { path: "" }, { path: "x".repeat(1001) }, { path: "a", n: 1 }]) {
      const result = await handleCall(handlers, "problems.reveal", input, context);
      expect(result).toMatchObject({ ok: false, error: { code: "API_INPUT_INVALID" } });
    }
    expect(handlers["problems.reveal"]).not.toHaveBeenCalled();
  });

  it("refuses an edit to a path outside entries/ without calling the handler", async () => {
    const { handlers, context } = setup();
    for (const path of ["ngz.yaml", "entries/../ngz.yaml.md", "projects/atlas.md"]) {
      const input = { path, hash: "h", text: "x" };
      const result = await handleCall(handlers, "entry.update", input, context);
      expect(result).toMatchObject({ ok: false, error: { code: "API_INPUT_INVALID" } });
    }
    expect(handlers["entry.update"]).not.toHaveBeenCalled();
    const ok = { path: "entries/2026/12/x.md", hash: "h", text: "x" };
    expect(await handleCall(handlers, "entry.update", ok, context)).toMatchObject({
      ok: false,
      error: { code: "VAULT_FILE_CHANGED" },
    });
  });

  it("never takes a folder path from the page for vault calls or bad project input", async () => {
    const { handlers, context } = setup();
    for (const [method, input] of [
      ["vault.open", { dialogTitle: "Open", path: "C:\\Windows" }],
      ["vault.open", { dialogTitle: "" }],
      ["vault.create", { folder: "C:\\Windows", dialogTitle: "Create" }],
      ["vault.create", { folder: "pick", dialogTitle: "x".repeat(201) }],
      ["project.add", { slug: "../etc", name: "x" }],
      ["project.add", { slug: "Atlas", name: "x" }],
      ["project.add", { slug: "atlas", name: "  " }],
      ["project.view", { slug: "../etc" }],
      ["project.view", {}],
      ["project.setStatus", { slug: "../etc", status: "done", text: "x" }],
      ["project.setStatus", { slug: "atlas", status: "finished", text: "x" }],
      ["project.setStatus", { slug: "atlas", status: "done", text: "  " }],
      ["project.rename", { slug: "../etc", name: "x" }],
      ["project.rename", { slug: "atlas", name: "  " }],
      ["project.rename", { slug: "atlas", name: "x", newSlug: "../etc" }],
      ["project.rename", { slug: "atlas", name: "x", newSlug: "Orion" }],
    ] as const) {
      const result = await handleCall(handlers, method, input, context);
      expect(result).toMatchObject({ ok: false, error: { code: "API_INPUT_INVALID" } });
    }
    expect(handlers["vault.open"]).not.toHaveBeenCalled();
    expect(handlers["vault.create"]).not.toHaveBeenCalled();
    expect(handlers["project.add"]).not.toHaveBeenCalled();
    expect(handlers["project.view"]).not.toHaveBeenCalled();
    expect(handlers["project.setStatus"]).not.toHaveBeenCalled();
    expect(handlers["project.rename"]).not.toHaveBeenCalled();
  });

  it("logs an unexpected error and returns API_FAILED without its details", async () => {
    const bug = new TypeError("cannot read x of undefined at C:\\secret\\path");
    const { handlers, context, log } = setup(() => Promise.reject(bug));
    const result = await handleCall(handlers, "app.info", {}, context);
    expect(result).toEqual({
      ok: false,
      error: { code: "API_FAILED", message: "app.info failed unexpectedly" },
    });
    expect(log).toHaveBeenCalledWith("app.info failed", bug);
  });
});

describe("sendEvent", () => {
  function target(destroyed = false) {
    return { isDestroyed: () => destroyed, send: vi.fn() };
  }

  it("sends a checked payload on the event channel", () => {
    const t = target();
    sendEvent(t, "vault.changed", { paths: ["entries/2026/12/a.md"] });
    expect(t.send).toHaveBeenCalledWith(EVENT_CHANNEL, "vault.changed", {
      paths: ["entries/2026/12/a.md"],
    });
  });

  it("throws an NgzError on a payload that breaks the schema, sending nothing", () => {
    const t = target();
    const bad = { paths: [""] };
    expect(() => sendEvent(t, "vault.changed", bad)).toThrow(
      expect.objectContaining({ name: "NgzError", code: "API_OUTPUT_INVALID" }),
    );
    expect(t.send).not.toHaveBeenCalled();
  });

  it("sends nothing to a closed window", () => {
    const t = target(true);
    sendEvent(t, "vault.changed", { paths: [] });
    expect(t.send).not.toHaveBeenCalled();
  });
});
