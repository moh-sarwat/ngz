// Repo-level checks that keep the monorepo's structure and hard rules honest.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Packages from CLAUDE.md, and the workspace packages each may depend on (docs/SPEC.md). */
const allowedDeps: Record<string, readonly string[]> = {
  contracts: [],
  core: ["contracts"],
  parser: ["contracts", "core", "ai"],
  ai: ["contracts"],
  ui: ["contracts"],
  desktop: ["contracts", "core", "parser", "ai"],
  cli: ["contracts", "core", "parser"],
  eval: ["contracts", "parser", "ai"],
};

/** Packages that must stay free of Electron and React (CLAUDE.md). */
const headless = ["contracts", "core", "parser"];
const forbiddenInHeadless = /^(electron|react|react-dom)(\/|$)/;

interface PackageJson {
  name?: string;
  private?: boolean;
  type?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

function packageJson(name: string): PackageJson {
  return readJson<PackageJson>(join(root, "packages", name, "package.json"));
}

function allDeps(pkg: PackageJson): string[] {
  return Object.keys({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies });
}

function sourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && /\.(ts|tsx|mts|cts)$/.test(e.name))
    .map((e) => join(e.parentPath, e.name));
}

/** Module specifiers from import/export/require statements, enough for a guard test. */
function importedModules(source: string): string[] {
  const pattern = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']([^"']+)["']/g;
  return [...source.matchAll(pattern)].map((m) => m[1] ?? "");
}

const packageNames = Object.keys(allowedDeps);

describe("workspace", () => {
  it("has exactly the packages listed in CLAUDE.md", () => {
    const onDisk = readdirSync(join(root, "packages")).sort();
    expect(onDisk).toEqual([...packageNames].sort());
  });

  it.each(packageNames)("@ngz/%s is private, ESM and uses the strict base config", (name) => {
    const pkg = packageJson(name);
    expect(pkg.name).toBe(`@ngz/${name}`);
    expect(pkg.private).toBe(true);
    expect(pkg.type).toBe("module");
    const tsconfig = readJson<{ extends?: string }>(join(root, "packages", name, "tsconfig.json"));
    expect(tsconfig.extends).toBe("../../tsconfig.base.json");
  });

  it("base config is strict", () => {
    const base = readJson<{ compilerOptions: Record<string, unknown> }>(
      join(root, "tsconfig.base.json"),
    );
    expect(base.compilerOptions.strict).toBe(true);
    expect(base.compilerOptions.noUncheckedIndexedAccess).toBe(true);
  });
});

describe("dependency direction", () => {
  it.each(packageNames)("@ngz/%s only depends on allowed workspace packages", (name) => {
    const workspaceDeps = allDeps(packageJson(name))
      .filter((d) => d.startsWith("@ngz/"))
      .map((d) => d.slice("@ngz/".length));
    const disallowed = workspaceDeps.filter((d) => !allowedDeps[name]?.includes(d));
    expect(disallowed, `@ngz/${name} may only depend on: ${allowedDeps[name]?.join(", ")}`).toEqual(
      [],
    );
  });

  it.each(headless)("@ngz/%s never depends on or imports Electron or React", (name) => {
    const badDeps = allDeps(packageJson(name)).filter((d) => forbiddenInHeadless.test(d));
    expect(badDeps).toEqual([]);

    const offenders = sourceFiles(join(root, "packages", name, "src")).flatMap((file) =>
      importedModules(readFileSync(file, "utf8"))
        .filter((m) => forbiddenInHeadless.test(m))
        .map((m) => `${relative(root, file)} imports "${m}"`),
    );
    expect(offenders).toEqual([]);
  });
});

describe("private data stays out of git", () => {
  it.each([
    "packages/eval/datasets/private/real-entries.jsonl",
    "eval/datasets/private/real-entries.jsonl",
    "examples/vault/.ngz/index.sqlite",
  ])("%s is git-ignored", (path) => {
    // `git check-ignore` exits 0 when the path is ignored and throws otherwise.
    expect(() => execFileSync("git", ["check-ignore", "-q", path], { cwd: root })).not.toThrow();
  });
});
