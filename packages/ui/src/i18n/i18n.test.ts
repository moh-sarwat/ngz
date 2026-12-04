// @vitest-environment jsdom
import { NgzError } from "@ngz/contracts";
import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../api/client.js";
import { ar } from "./ar.js";
import { en } from "./en.js";
import {
  applyLanguage,
  createI18n,
  directionOf,
  formatLocale,
  loadLanguage,
  switchLanguage,
} from "./i18n.js";

/** Every key path in a strings object, e.g. `appInfo.failed`. */
function keys(value: object, prefix = ""): string[] {
  return Object.entries(value).flatMap(([key, v]) =>
    typeof v === "string" ? [`${prefix}${key}`] : keys(v as object, `${prefix}${key}.`),
  );
}

function client(call: (method: string, input: unknown) => Promise<unknown>): ApiClient {
  return { call: vi.fn(call), on: vi.fn(() => () => {}) } as unknown as ApiClient;
}

describe("the strings", () => {
  it("have the same keys in English and Arabic, none empty", () => {
    expect(keys(ar).sort()).toEqual(keys(en).sort());
    for (const strings of [en, ar]) {
      for (const key of keys(strings)) {
        const text = key
          .split(".")
          .reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], strings);
        expect(text, key).not.toBe("");
      }
    }
  });

  it("are Arabic in the Arabic file, apart from the product name", () => {
    for (const key of keys(ar).filter((k) => k !== "app.name")) {
      const text = key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], ar);
      expect(text, key).toMatch(/[؀-ۿ]/);
    }
  });
});

describe("createI18n", () => {
  it("translates in the language it is given, at once", () => {
    expect(createI18n("en").t("appInfo.failed")).toBe(en.appInfo.failed);
    expect(createI18n("ar").t("appInfo.failed")).toBe(ar.appInfo.failed);
  });

  it("sets the page's lang and dir, and follows a change of language", async () => {
    const i18n = createI18n("ar", document);
    expect(document.documentElement.lang).toBe("ar");
    expect(document.documentElement.dir).toBe("rtl");
    await i18n.changeLanguage("en");
    expect(document.documentElement.lang).toBe("en");
    expect(document.documentElement.dir).toBe("ltr");
  });
});

describe("direction and formatting", () => {
  it("is right to left for Arabic only", () => {
    expect(directionOf("ar")).toBe("rtl");
    expect(directionOf("en")).toBe("ltr");
    applyLanguage(document, "ar");
    expect(document.documentElement.dir).toBe("rtl");
  });

  it("keeps Western digits in Arabic", () => {
    const n = new Intl.NumberFormat(formatLocale("ar")).format(1234);
    expect(n).toMatch(/^1.?234$/);
    const d = new Intl.DateTimeFormat(formatLocale("ar"), { day: "numeric" }).format(
      new Date(2026, 11, 28),
    );
    expect(d).toBe("28");
  });
});

describe("loadLanguage", () => {
  it("uses the language the main process gives", async () => {
    const api = client(async () => ({ language: "ar" }));
    expect(await loadLanguage(api)).toBe("ar");
    expect(api.call).toHaveBeenCalledWith("settings.get", {});
  });

  it("falls back to English with no bridge, or when the call fails", async () => {
    expect(await loadLanguage(undefined)).toBe("en");
    const log = vi.fn();
    const error = new NgzError("API_FAILED", "settings.get failed");
    expect(
      await loadLanguage(
        client(() => Promise.reject(error)),
        log,
      ),
    ).toBe("en");
    expect(log).toHaveBeenCalledWith(error);
  });
});

describe("switchLanguage", () => {
  it("saves the choice, then shows the language the main process says is in force", async () => {
    const i18n = createI18n("en");
    const api = client(async () => ({ language: "ar" }));
    await switchLanguage(api, i18n, "ar");
    expect(api.call).toHaveBeenCalledWith("settings.set", { language: "ar" });
    expect(i18n.language).toBe("ar");
  });

  it("keeps the current language when saving fails", async () => {
    const i18n = createI18n("en");
    const api = client(() => Promise.reject(new NgzError("API_FAILED", "x")));
    await expect(switchLanguage(api, i18n, "ar")).rejects.toThrow(NgzError);
    expect(i18n.language).toBe("en");
  });
});
