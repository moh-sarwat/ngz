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
