import { type NgzBridge, NgzError } from "@ngz/contracts";
import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "./client.js";

const info = { version: "1.2.3", platform: "win32", sqlite: { version: "3.50.0", fts5: true } };

/** A stand-in for the preload bridge: `reply` is what call() resolves with. */
function fakeBridge(reply: unknown) {
  let listener: ((payload: unknown) => void) | undefined;
  const bridge: NgzBridge = {
    call: vi.fn(async () => reply),
    on: vi.fn((_event, l) => {
      listener = l;
      return () => {
        listener = undefined;
      };
    }),
  };
  return { bridge, emit: (payload: unknown) => listener?.(payload) };
}

async function rejection(promise: Promise<unknown>): Promise<NgzError> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  if (!(error instanceof NgzError)) throw new Error(`expected an NgzError, got ${String(error)}`);
  return error;
}

describe("createApiClient().call", () => {
  it("returns the checked value of a successful call", async () => {
    const { bridge } = fakeBridge({ ok: true, value: info });
    expect(await createApiClient(bridge).call("app.info", {})).toEqual(info);
    expect(bridge.call).toHaveBeenCalledWith("app.info", {});
  });

  it("rejects with the main process's error code", async () => {
    const { bridge } = fakeBridge({ ok: false, error: { code: "VAULT_NOT_FOUND", message: "m" } });
    const error = await rejection(createApiClient(bridge).call("app.info", {}));
    expect(error.code).toBe("VAULT_NOT_FOUND");
    expect(error.message).toBe("m");
  });

  it("rejects a reply that is not an ApiResult", async () => {
    for (const reply of [undefined, "ok", { ok: "yes" }, { ok: false, error: { code: "NOPE" } }]) {
      const error = await rejection(createApiClient(fakeBridge(reply).bridge).call("app.info", {}));
      expect(error.code).toBe("API_OUTPUT_INVALID");
    }
  });

  it("turns a failure of the bridge itself into an NgzError", async () => {
    const { bridge } = fakeBridge(undefined);
    const cloneError = new Error("An object could not be cloned.");
    vi.mocked(bridge.call).mockRejectedValueOnce(cloneError);
    const error = await rejection(createApiClient(bridge).call("app.info", {}));
    expect(error.code).toBe("API_FAILED");
    expect(error.cause).toBe(cloneError);
  });

  it("rejects a value that breaks the call's output schema", async () => {
    const { bridge } = fakeBridge({ ok: true, value: { ...info, version: 7 } });
    const error = await rejection(createApiClient(bridge).call("app.info", {}));
    expect(error.code).toBe("API_OUTPUT_INVALID");
  });
});

describe("createApiClient().on", () => {
  it("passes on checked payloads and stops when asked", () => {
    const { bridge, emit } = fakeBridge(undefined);
    const listener = vi.fn();
    const stop = createApiClient(bridge).on("vault.changed", listener);
    expect(bridge.on).toHaveBeenCalledWith("vault.changed", expect.any(Function));
    emit({ paths: ["projects/alpha.md"] });
    expect(listener).toHaveBeenCalledWith({ paths: ["projects/alpha.md"] });
    stop();
    emit({ paths: ["projects/beta.md"] });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("reports a payload that breaks the schema instead of passing it on", () => {
    const { bridge, emit } = fakeBridge(undefined);
    const listener = vi.fn();
    const onInvalid = vi.fn();
    createApiClient(bridge, onInvalid).on("vault.changed", listener);
    emit({ paths: "all" });
    expect(listener).not.toHaveBeenCalled();
    expect(onInvalid).toHaveBeenCalledWith(expect.objectContaining({ code: "API_OUTPUT_INVALID" }));
  });
});
