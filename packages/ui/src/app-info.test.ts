import { NgzError } from "@ngz/contracts";
import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "./api/client.js";
import { loadAppInfoLine } from "./app-info.js";

function client(call: () => Promise<unknown>): ApiClient {
  return { call: vi.fn(call), on: vi.fn(() => () => {}) } as unknown as ApiClient;
}

const info = { version: "1.2.3", platform: "linux", sqlite: { version: "3.50.0", fts5: true } };

describe("loadAppInfoLine", () => {
  it("shows the version when the call succeeds", async () => {
    const line = await loadAppInfoLine(client(async () => info));
    expect(line).toEqual({ kind: "version", version: "1.2.3" });
  });

  it("shows the error's code, and logs the error, when the call fails", async () => {
    const error = new NgzError("API_OUTPUT_INVALID", "app.info: bad version");
    const log = vi.fn();
    const line = await loadAppInfoLine(
      client(() => Promise.reject(error)),
      log,
    );
    expect(line).toEqual({ kind: "error", code: "API_OUTPUT_INVALID" });
    expect(log).toHaveBeenCalledWith(error);
  });

  it("shows API_FAILED for an error that is not an NgzError", async () => {
    const line = await loadAppInfoLine(
      client(() => Promise.reject(new TypeError("x"))),
      () => {},
    );
    expect(line).toEqual({ kind: "error", code: "API_FAILED" });
  });

  it("shows NO_BRIDGE when the page runs outside the desktop app", async () => {
    expect(await loadAppInfoLine(undefined)).toEqual({ kind: "error", code: "NO_BRIDGE" });
  });
});
