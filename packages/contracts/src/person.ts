// people.yaml (docs/VAULT_FORMAT.md §5).
import { z } from "zod";
import { checkUnique, Handle, withEmptyOptionals } from "./primitives.js";

/** One person. Unknown keys are kept. */
export const Person = withEmptyOptionals(
  ["aliases"],
  z.looseObject({
    handle: Handle,
    name: z.string().min(1),
    aliases: z.array(z.string().min(1)).optional(),
  }),
);
export type Person = z.infer<typeof Person>;

/** The whole people.yaml file: a list with unique handles. */
export const PeopleFile = z.array(Person).superRefine((people, ctx) => {
  checkUnique(
    ctx,
    people.map((p) => p.handle),
    "handle",
    (i) => [i, "handle"],
  );
});
export type PeopleFile = z.infer<typeof PeopleFile>;
