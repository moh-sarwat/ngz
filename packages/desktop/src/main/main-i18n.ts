// i18next for the main process's own words (the tray, the close note), in the UI's language
// (ADR-0020). No Electron here, so it is tested on its own.
import type { UiLanguage } from "@ngz/contracts";
import { createInstance, type TFunction } from "i18next";
import { ar } from "./strings/ar.js";
import { en } from "./strings/en.js";

export const mainResources = { en: { translation: en }, ar: { translation: ar } } as const;

/** The main process's strings in `language`, ready at once (they are bundled). */
export function mainText(language: UiLanguage): TFunction {
  const instance = createInstance();
  void instance.init({
    resources: mainResources,
    lng: language,
    fallbackLng: "en",
    supportedLngs: ["en", "ar"],
    initAsync: false,
    // Menus and dialogs show text as given; nothing here is HTML.
    interpolation: { escapeValue: false },
    returnNull: false,
  });
  return instance.t;
}
