import { join, resolve } from "node:path";
import { NgzError } from "@ngz/contracts";
import { describe, expect, it } from "vitest";
import { resolveInVault } from "./vault-path.js";

const vault = resolve("some", "vault");

describe("resolveInVault", () => {
  it("resolves a relative path and reports it with / separators", () => {
    expect(resolveInVault(vault, "entries/2026/12/a.md")).toEqual({
      abs: join(vault, "entries", "2026", "12", "a.md"),
      rel: "entries/2026/12/a.md",
    });
  });

  it("accepts the OS separator in the input", () => {
    expect(resolveInVault(vault, join("projects", "atlas.md")).rel).toBe("projects/atlas.md");
  });

  it("allows names that merely start with two dots", () => {
    expect(resolveInVault(vault, "..notes.md").rel).toBe("..notes.md");
  });

  it.each([
    ["a parent folder", "../outside.md"],
    ["a sneaky parent folder", "entries/../../outside.md"],
    ["an absolute path elsewhere", resolve("elsewhere", "x.md")],
    ["the vault itself", "."],
  ])("refuses %s", (_label, rel) => {
    expect(() => resolveInVault(vault, rel)).toThrow(
      expect.objectContaining({ name: "NgzError", code: "VAULT_PATH_OUTSIDE" }),
    );
    expect(() => resolveInVault(vault, rel)).toThrow(NgzError);
  });
});
