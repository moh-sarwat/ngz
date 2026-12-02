import { describe, expect, it } from "vitest";
import { PeopleFile, Person } from "./person.js";

describe("Person", () => {
  it("accepts a handle with a name, Arabic aliases optional", () => {
    expect(
      Person.safeParse({ handle: "sara", name: "Sara Haddad", aliases: ["سارة"] }).success,
    ).toBe(true);
    expect(Person.safeParse({ handle: "omar", name: "Omar Khalil" }).success).toBe(true);
  });

  it("accepts a person added from an unknown @handle (name equals handle)", () => {
    expect(Person.safeParse({ handle: "lina", name: "lina" }).success).toBe(true);
  });

  it.each([
    ["no handle", { name: "Sara" }],
    ["no name", { handle: "sara" }],
    ["empty name", { handle: "sara", name: "" }],
    ["bad handle", { handle: "Sara H", name: "Sara" }],
    ["aliases not a list", { handle: "sara", name: "Sara", aliases: "سارة" }],
  ])("rejects %s", (_why, input) => {
    expect(Person.safeParse(input).success).toBe(false);
  });

  it("keeps unknown keys", () => {
    const input = { handle: "sara", name: "Sara", email: "sara@example.com" };
    expect(Person.parse(input)).toEqual(input);
  });
});

describe("PeopleFile", () => {
  it("accepts an empty list", () => {
    expect(PeopleFile.safeParse([]).success).toBe(true);
  });

  it("rejects a repeated handle, pointing at the second one", () => {
    const result = PeopleFile.safeParse([
      { handle: "sara", name: "Sara" },
      { handle: "omar", name: "Omar" },
      { handle: "sara", name: "Sara H" },
    ]);
    expect(result.error?.issues.map((i) => i.path)).toEqual([[2, "handle"]]);
  });

  it("rejects a file that is not a list", () => {
    expect(PeopleFile.safeParse({ sara: "Sara" }).success).toBe(false);
  });
});
