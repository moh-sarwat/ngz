import { describe, expect, it } from "vitest";
import { isUnusableFile, NgzError, ProblemCode } from "./errors.js";

describe("Problems", () => {
  it("separates files NGZ cannot use from files it only flags (ADR-0007)", () => {
    const unusable = ProblemCode.options.filter((code) => isUnusableFile({ code }));
    expect(unusable).toEqual([
      "FILE_MISSING",
      "FRONTMATTER_MISSING",
      "YAML_INVALID",
      "SCHEMA_INVALID",
      "VERSION_TOO_NEW",
    ]);
    expect(isUnusableFile({ code: "DUPLICATE_ID" })).toBe(false);
    expect(isUnusableFile({ code: "PROJECT_MISSING" })).toBe(false);
  });
});

describe("NgzError", () => {
  it("carries a stable code", () => {
    const error = new NgzError("VAULT_NOT_TRASHABLE", "no");
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ name: "NgzError", code: "VAULT_NOT_TRASHABLE" });
  });
});
