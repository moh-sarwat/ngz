// Arabic UI strings, with the same keys as en.ts (the type makes sure of it).
import type { Messages } from "./en.js";

export const ar: Messages = {
  app: {
    name: "NGZ",
  },
  appInfo: {
    noBridge: "لا يستطيع NGZ الوصول إلى عمليته الخلفية. أعد تشغيل التطبيق.",
    failed: "تعذّر على NGZ تحميل بياناته. رمز الخطأ:",
  },
  shortcuts: {
    sheet: {
      title: "اختصارات لوحة المفاتيح",
      hintBefore: "اضغط",
      hintAfter: "لعرض كل الاختصارات.",
      layout: "تبقى المفاتيح في أماكنها نفسها مع تخطيط لوحة المفاتيح العربي.",
      close: "إغلاق",
      thenWord: "ثم",
      remapped: "مُعيَّن في ngz.yaml",
    },
    where: {
      global: "من أي تطبيق",
      app: "في أي مكان داخل NGZ",
      input: "أثناء كتابة مُدخَل",
      list: "في قائمة",
      project: "في صفحة مشروع",
      review: "في المراجعة",
    },
    actions: {
      capture: { quick: "تدوين سريع" },
      palette: { open: "لوحة الأوامر" },
      search: { open: "بحث" },
      help: { shortcuts: "عرض هذه الاختصارات" },
      dialog: { close: "إغلاق نافذة كهذه" },
      input: { focus: "الانتقال إلى خانة الكتابة", leave: "مغادرة خانة الكتابة" },
      go: {
        capture: "الانتقال إلى التدوين",
        project: "الانتقال إلى مشروع",
        timeline: "الانتقال إلى الخط الزمني",
      },
      language: { switch: "التبديل بين العربية والإنجليزية" },
      undo: "تراجع",
      entry: {
        save: "حفظ",
        newLine: "سطر جديد",
        acceptChips: "قبول الوسوم المقترحة",
        saveAsTyped: "حفظ كما كُتب تمامًا، دون الذكاء الاصطناعي",
        editLast: "تعديل آخر مُدخَل (والخانة فارغة)",
      },
      list: {
        next: "العنصر التالي",
        previous: "العنصر السابق",
        open: "فتح العنصر",
        edit: "تعديل",
        resolve: "إغلاق مسألة مفتوحة",
        changeType: "تغيير النوع",
        changeProject: "تغيير المشروع",
        changeDate: "تغيير التاريخ",
        trash: "نقل إلى سلة المحذوفات",
      },
      project: { setStatus: "تعيين حالة المشروع" },
    },
    warnings: {
      title: "لم تُستخدم بعض الاختصارات في ngz.yaml، وبقيت لهذه الإجراءات مفاتيحها المعتادة:",
      UNKNOWN_ACTION: "لا يوجد إجراء بهذا الاسم.",
      UNREADABLE_KEYS:
        "تعذّر على NGZ قراءة هذه المفاتيح. اكتبها كما تظهر على لوحة مفاتيح إنجليزية، مثل Ctrl+K أو G P.",
      KEYS_TAKEN: "هذه المفاتيح مخصّصة بالفعل للإجراء",
    },
  },
};
