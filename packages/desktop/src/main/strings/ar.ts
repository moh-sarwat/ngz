// The main process's own words, in Arabic. Key names stay in English, as printed on the keys.
import type { MainStrings } from "./en.js";

export const ar: MainStrings = {
  tray: {
    tooltip: "NGZ",
    open: "فتح NGZ",
    quick: "تدوين سريع",
    startAtLogin: "تشغيل NGZ عند تسجيل الدخول",
    quit: "إنهاء NGZ",
  },
  closeNote: {
    title: "NGZ ما زال يعمل",
    message: "NGZ ما زال يعمل، فيبقى {{quickKey}} يفتح التدوين السريع من أي تطبيق.",
    detail:
      "افتح النافذة مجددًا من أيقونة NGZ في شريط النظام، أو بتشغيل NGZ. للإنهاء، اضغط {{quitKey}} داخل NGZ أو اختر «إنهاء NGZ» من قائمة الأيقونة.",
    ok: "حسنًا",
    quit: "إنهاء NGZ",
  },
};
