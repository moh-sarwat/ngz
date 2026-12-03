// Every file in examples/vault/ must satisfy the contracts: the example is the format's
// reference fixture, so a schema that rejects it is wrong (or the example is).
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { EntryFrontmatter } from "./entry.js";
import { PeopleFile } from "./person.js";
import { ProjectFrontmatter } from "./project.js";
import { DEFAULT_TYPES, TypesFile } from "./type-def.js";
import { resolveVaultConfig, VaultConfig } from "./vault-config.js";

const vault = join(dirname(fileURLToPath(import.meta.url)), "../../../examples/vault");

function markdownFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name.endsWith(".md"))
    .map((e) => join(e.parentPath, e.name))
    .sort();
}

/** Test-only frontmatter split; the real reader (with BOM/CRLF handling) is core's job. */
function frontmatter(path: string): unknown {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(readFileSync(path, "utf8"));
  if (!match) throw new Error(`no frontmatter in ${path}`);
  return parse(match[1] ?? "");
}

function yamlFile(name: string): unknown {
  return parse(readFileSync(join(vault, name), "utf8"));
}

const entries = markdownFiles(join(vault, "entries")).map((p) => [relative(vault, p), p]);
const projects = markdownFiles(join(vault, "projects")).map((p) => [relative(vault, p), p]);

describe("examples/vault", () => {
  it("has entries and projects to check", () => {
    expect(entries.length).toBeGreaterThanOrEqual(8);
    expect(projects.length).toBeGreaterThanOrEqual(2);
  });

  it.each(entries)("entry %s is valid", (_name, path) => {
    const result = EntryFrontmatter.safeParse(frontmatter(path));
    expect(result.error?.issues).toBeUndefined();
  });

  it.each(projects)("project %s is valid and its slug matches the file name", (name, path) => {
    const result = ProjectFrontmatter.safeParse(frontmatter(path));
    expect(result.error?.issues).toBeUndefined();
    expect(`projects/${result.data?.slug}.md`).toBe(name.replaceAll("\\", "/"));
  });

  it("types.yaml is valid", () => {
    const result = TypesFile.safeParse(yamlFile("types.yaml"));
    expect(result.error?.issues).toBeUndefined();
    // The example is also the list a new vault starts with (ADR-0009).
    expect(result.data).toEqual(DEFAULT_TYPES);
  });

  it("people.yaml is valid", () => {
    const result = PeopleFile.safeParse(yamlFile("people.yaml"));
    expect(result.error?.issues).toBeUndefined();
  });

  it("ngz.yaml is valid", () => {
    const config = VaultConfig.parse(yamlFile("ngz.yaml"));
    expect(resolveVaultConfig(config).locale.date_order).toBe("DMY");
  });

  it("every entry's type, project and people exist in the vault", () => {
    const types = new Set([
      "status",
      "resolution",
      ...TypesFile.parse(yamlFile("types.yaml")).map((t) => t.key),
    ]);
    const handles = new Set(PeopleFile.parse(yamlFile("people.yaml")).map((p) => p.handle));
    const slugs = new Set(
      projects.map(([, p]) => ProjectFrontmatter.parse(frontmatter(p ?? "")).slug),
    );
    for (const [, path] of entries) {
      const e = EntryFrontmatter.parse(frontmatter(path ?? ""));
      expect(types).toContain(e.type);
      if (e.project) expect(slugs).toContain(e.project);
      for (const h of [...(e.people ?? []), ...(e.owner ? [e.owner] : [])])
        expect(handles).toContain(h);
    }
  });
});
