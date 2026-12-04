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
    warnings: {
      title: "لم تُستخدم بعض الاختصارات في ngz.yaml، وبقيت لهذه الإجراءات مفاتيحها المعتادة:",
      UNKNOWN_ACTION: "لا يوجد إجراء بهذا الاسم.",
      UNREADABLE_KEYS:
        "تعذّر على NGZ قراءة هذه المفاتيح. اكتبها كما تظهر على لوحة مفاتيح إنجليزية، مثل Ctrl+K أو G P.",
      KEYS_TAKEN: "هذه المفاتيح مخصّصة بالفعل للإجراء",
    },
  },
};
