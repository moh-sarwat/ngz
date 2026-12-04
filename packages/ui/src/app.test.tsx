// @vitest-environment jsdom
import { NgzError } from "@ngz/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApiClient } from "./api/client.js";
import { App } from "./app.js";
import { ar } from "./i18n/ar.js";
import { en } from "./i18n/en.js";
import { createI18n } from "./i18n/i18n.js";

afterEach(cleanup);

function client(call: () => Promise<unknown>): ApiClient {
  return { call: vi.fn(call), on: vi.fn(() => () => {}) } as unknown as ApiClient;
}

const info = { version: "1.2.3", platform: "linux", sqlite: { version: "3.50.0", fts5: true } };
const failing = () => client(() => Promise.reject(new NgzError("API_OUTPUT_INVALID", "bad")));

function show(language: "en" | "ar", api: ApiClient | undefined) {
  return render(
    <I18nextProvider i18n={createI18n(language, document)}>
      <App api={api} />
    </I18nextProvider>,
  );
}

describe("App", () => {
  it("shows the version from the bridge", async () => {
    show(
      "en",
      client(async () => info),
    );
    expect(await screen.findByText("1.2.3")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    ["en", en],
    ["ar", ar],
  ] as const)("explains a failed call in %s, with the code kept left to right", async (lng, s) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    show(lng, failing());
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(`${s.appInfo.failed} API_OUTPUT_INVALID`);
    expect(alert.querySelector("bdi")?.textContent).toBe("API_OUTPUT_INVALID");
    expect(document.documentElement.dir).toBe(lng === "ar" ? "rtl" : "ltr");
  });

  it("says the bridge is missing, in Arabic", async () => {
    show("ar", undefined);
    expect((await screen.findByRole("alert")).textContent).toBe(ar.appInfo.noBridge);
  });
});
