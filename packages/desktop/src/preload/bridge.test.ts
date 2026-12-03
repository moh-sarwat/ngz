import { CALL_CHANNEL, EVENT_CHANNEL, NgzError } from "@ngz/contracts";
import { describe, expect, it, vi } from "vitest";
import { createBridge } from "./bridge.js";

type IpcListener = (event: unknown, ...args: unknown[]) => void;

/** A stand-in for ipcRenderer that records its listeners and can send events to them. */
function fakeIpc() {
  const ipcListeners: IpcListener[] = [];
  const ipc = {
    invoke: vi.fn(async (..._args: unknown[]): Promise<unknown> => ({ ok: true, value: 1 })),
    on: vi.fn((channel: string, listener: IpcListener) => {
      if (channel === EVENT_CHANNEL) ipcListeners.push(listener);
      return ipc;
    }),
  };
  const send = (name: unknown, payload: unknown) => {
    for (const l of ipcListeners) l({ sender: "secret" }, name, payload);
  };
  // The cast: tests need only invoke and on, not the rest of IpcRenderer's overloads.
  const report = vi.fn();
  const bridge = createBridge(ipc as unknown as Parameters<typeof createBridge>[0], report);
  return { ipc, ipcListeners, send, bridge, report };
}

describe("the preload bridge", () => {
  it("has exactly call and on", () => {
    expect(Object.keys(fakeIpc().bridge).sort()).toEqual(["call", "on"]);
  });

  it("forwards every call to the main process unchanged, even a bad one", async () => {
    const { ipc, bridge } = fakeIpc();
    await bridge.call("app.info", {});
    await bridge.call(42 as unknown as string, undefined);
    expect(ipc.invoke).toHaveBeenNthCalledWith(1, CALL_CHANNEL, "app.info", {});
    expect(ipc.invoke).toHaveBeenNthCalledWith(2, CALL_CHANNEL, 42, undefined);
  });

  it("uses one IPC listener however many subscribe", () => {
    const { ipcListeners, bridge } = fakeIpc();
    for (let i = 0; i < 20; i++) bridge.on("vault.changed", () => {});
    expect(ipcListeners).toHaveLength(1);
  });

  it("sends each event only to its own listeners, without Electron's event object", () => {
    const { send, bridge } = fakeIpc();
    const changed = vi.fn();
    const other = vi.fn();
    bridge.on("vault.changed", changed);
    bridge.on("other.event", other);
    send("vault.changed", { paths: [] });
    expect(changed).toHaveBeenCalledExactlyOnceWith({ paths: [] });
    expect(other).not.toHaveBeenCalled();
    send(undefined, {});
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("stops one subscription without touching the others", () => {
    const { send, bridge } = fakeIpc();
    const listener = vi.fn();
    const stopFirst = bridge.on("vault.changed", listener);
    bridge.on("vault.changed", listener);
    send("vault.changed", 1);
    expect(listener).toHaveBeenCalledTimes(2);
    stopFirst();
    stopFirst();
    send("vault.changed", 2);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("still sends the event to the others when one listener throws, and reports it", () => {
    const { send, bridge, report } = fakeIpc();
    const bug = new Error("listener bug");
    const after = vi.fn();
    bridge.on("vault.changed", () => {
      throw bug;
    });
    bridge.on("vault.changed", after);
    expect(() => send("vault.changed", 1)).not.toThrow();
    expect(after).toHaveBeenCalledExactlyOnceWith(1);
    expect(report).toHaveBeenCalledWith("a listener for vault.changed failed", bug);
  });

  it("reports an event whose name is not a string instead of dropping it silently", () => {
    const { send, bridge, report } = fakeIpc();
    const listener = vi.fn();
    bridge.on("vault.changed", listener);
    send(7, {});
    expect(listener).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledWith(expect.stringContaining("not a string: 7"));
  });

  it("does not skip a listener when another unsubscribes during the event", () => {
    const { send, bridge } = fakeIpc();
    const second = vi.fn();
    const stop = bridge.on("vault.changed", () => stop());
    bridge.on("vault.changed", second);
    send("vault.changed", 1);
    expect(second).toHaveBeenCalledOnce();
  });

  it("refuses a bad subscription with an NgzError", () => {
    const { bridge } = fakeIpc();
    const bad = () => bridge.on(1 as unknown as string, () => {});
    expect(bad).toThrow(NgzError);
    expect(bad).toThrow(expect.objectContaining({ code: "API_INPUT_INVALID" }));
  });
});
