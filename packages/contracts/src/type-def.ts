// types.yaml (docs/VAULT_FORMAT.md §6).
import { z } from "zod";
import { checkUnique, withEmptyOptionals } from "./primitives.js";

/** Types every vault has; they are not in types.yaml and cannot be edited. */
export const SYSTEM_TYPES = ["status", "resolution"] as const;
export type SystemType = (typeof SYSTEM_TYPES)[number];

/** Entry fields a type may opt into. */
export const TypeField = z.enum(["owner", "due"]);
export type TypeField = z.infer<typeof TypeField>;

export const TypeKey = z
  .string()
  .regex(/^[a-z][a-z0-9-]*$/, "must start with a-z, then a-z, 0-9 or hyphens");
export type TypeKey = z.infer<typeof TypeKey>;

/** One entry type. Unknown keys are kept. */
export const TypeDef = withEmptyOptionals(
  ["keywords", "fields"],
  z.looseObject({
    key: TypeKey.refine((k) => !(SYSTEM_TYPES as readonly string[]).includes(k), {
      message: "is a system type and cannot be defined in types.yaml",
    }),
    label: z.string().min(1),
    label_ar: z.string().min(1),
    letter: z.string().regex(/^[a-z]$/, "must be one lowercase letter a-z"),
    loop: z.boolean(),
    keywords: z.array(z.string().min(1)).optional(),
    fields: z
      .array(TypeField)
      .refine((f) => new Set(f).size === f.length, { message: "must not repeat a field" })
      .optional(),
  }),
);
export type TypeDef = z.infer<typeof TypeDef>;

/** The whole types.yaml file: a list with unique `key` and unique `letter`. */
export const TypesFile = z.array(TypeDef).superRefine((types, ctx) => {
  checkUnique(
    ctx,
    types.map((t) => t.key),
    "key",
    (i) => [i, "key"],
  );
  checkUnique(
    ctx,
    types.map((t) => t.letter),
    "letter",
    (i) => [i, "letter"],
  );
});
export type TypesFile = z.infer<typeof TypesFile>;

/**
 * The types a new vault starts with; examples/vault/types.yaml holds the same list. Also
 * used to decide which entries are open loops while types.yaml is unusable (ADR-0009).
 */
export const DEFAULT_TYPES: TypesFile = TypesFile.parse([
  { key: "update", label: "Update", label_ar: "تحديث", letter: "u", loop: false },
  {
    key: "blocker",
    label: "Blocker",
    label_ar: "عائق",
    letter: "b",
    loop: true,
    keywords: ["blocked", "stuck", "can't proceed", "متوقف"],
  },
  {
    key: "decision",
    label: "Decision",
    label_ar: "قرار",
    letter: "d",
    loop: false,
    keywords: ["decided", "agreed", "approved", "تقرر"],
  },
  { key: "meeting", label: "Meeting", label_ar: "اجتماع", letter: "m", loop: false },
  { key: "discussion", label: "Discussion", label_ar: "نقاش", letter: "c", loop: false },
  {
    key: "objection",
    label: "Objection",
    label_ar: "اعتراض",
    letter: "o",
    loop: true,
    keywords: ["objected", "pushed back", "disagrees"],
  },
  {
    key: "risk",
    label: "Risk",
    label_ar: "مخاطرة",
    letter: "r",
    loop: true,
    keywords: ["risk", "might slip", "concern"],
  },
  {
    key: "action",
    label: "Action",
    label_ar: "إجراء",
    letter: "a",
    loop: true,
    fields: ["owner", "due"],
  },
  {
    key: "waiting",
    label: "Waiting on",
    label_ar: "بانتظار",
    letter: "w",
    loop: true,
    fields: ["owner", "due"],
    keywords: ["waiting for", "pending from"],
  },
  { key: "note", label: "Note", label_ar: "ملاحظة", letter: "n", loop: false },
]);
