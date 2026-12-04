// Sets up i18next for the UI and keeps the page's language and direction in step with it
// (ADR-0020). The UI's direction follows its language; each entry still sets its own with
// dir="auto" (docs/SPEC.md).
import type { UiLanguage } from "@ngz/contracts";
import { createInstance, type i18n } from "i18next";
import type { ApiClient } from "../api/client.js";
import { ar } from "./ar.js";
import { en } from "./en.js";

export const resources = { en: { translation: en }, ar: { translation: ar } } as const;

/** The text direction of a UI language. */
export function directionOf(language: UiLanguage): "ltr" | "rtl" {
  return language === "ar" ? "rtl" : "ltr";
}

/**
 * The locale for formatting numbers and dates. Arabic keeps Western digits 0–9 (ADR-0020),
 * so counts, dates and ids look the same in both languages.
 */
export function formatLocale(language: UiLanguage): string {
  return language === "ar" ? "ar-u-nu-latn" : "en";
}

/** Sets `lang` and `dir` on the page's root element. */
export function applyLanguage(doc: Document, language: UiLanguage): void {
  doc.documentElement.lang = language;
  doc.documentElement.dir = directionOf(language);
}

/**
 * A ready i18next instance in `language`. The strings are bundled, so it is ready at once.
 * When `doc` is given, the page's `lang` and `dir` follow every change of language.
 */
export function createI18n(language: UiLanguage, doc?: Document): i18n {
  const instance = createInstance();
  void instance.init({
    resources,
    lng: language,
    fallbackLng: "en",
    supportedLngs: ["en", "ar"],
    initAsync: false,
    // React escapes text itself.
    interpolation: { escapeValue: false },
    returnNull: false,
  });
  if (doc !== undefined) {
    applyLanguage(doc, language);
    instance.on("languageChanged", (lng) => {
      if (lng === "en" || lng === "ar") applyLanguage(doc, lng);
    });
  }
  return instance;
}

/**
 * The language to start in, from the main process. English when there is no bridge or the
 * call fails, so the page always opens; the failure is logged.
 */
export async function loadLanguage(
  api: ApiClient | undefined,
  log: (error: unknown) => void = (error) => console.error(error),
): Promise<UiLanguage> {
  if (api === undefined) return "en";
  try {
    return (await api.call("settings.get", {})).language;
  } catch (error) {
    log(error);
    return "en";
  }
}

/** Saves the choice in the app's settings, then switches the UI to the language now in force. */
export async function switchLanguage(
  api: ApiClient,
  instance: i18n,
  language: UiLanguage,
): Promise<void> {
  const settings = await api.call("settings.set", { language });
  await instance.changeLanguage(settings.language);
}
