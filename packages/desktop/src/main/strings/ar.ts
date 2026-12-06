// The main process's own words, in Arabic. Key names stay in English, as printed on the keys.
import type { MainStrings } from "./en.js";

export const ar: MainStrings = {
  tray: {
    tooltip: "NGZ",
    open: "فتح NGZ",
    quick: "تدوين سريع",
    startAtLogin: "تشغيل NGZ عند تسجيل الدخول",
    gitBackup: "النسخ الاحتياطي عبر Git",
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
  backupFailed: {
    title: "تعذّر تشغيل النسخ الاحتياطي عبر Git",
    GIT_NOT_FOUND:
      "Git غير مثبّت على هذا الحاسوب، أو لا يجده NGZ. ثبّت Git ثم شغّل النسخ الاحتياطي مجددًا.",
    GIT_NESTED_REPO:
      "هذه الخزنة مجلد داخل مستودع Git آخر. لا يعمل النسخ الاحتياطي إلا إذا كانت الخزنة مستودعًا مستقلًا.",
    GIT_FAILED: "تعذّر على Git إنشاء النسخة الاحتياطية الأولى.",
    other: "حدث خطأ ما.",
    ok: "حسنًا",
  },
};
