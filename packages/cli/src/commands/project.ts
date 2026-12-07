// `ngz project add <slug> ['<name>'] [--alias <a>]…` and `ngz project rename <old> <new>`
// (ADR-0015). Both refuse a vault whose ngz.yaml this build cannot use, then bring the index
// up to date; an index failure after the files are written is a warning, never a rollback.
import {
  NgzError,
  type ProjectFrontmatter,
  projectVersionFor,
  Slug,
  type VaultConfig,
} from "@ngz/contracts";
import {
  createProject,
  foldForSearch,
  readProjects,
  readVaultConfig,
  renameProject,
  VaultIndex,
} from "@ngz/core";
import { EXIT, type ExitCode, type Io, UsageError } from "../io.js";

export interface ProjectOptions {
  aliases: string[];
}

export async function project(
  args: string[],
  options: ProjectOptions,
  vault: string,
  io: Io,
): Promise<ExitCode> {
  const [sub, ...rest] = args;
  if (sub !== "add" && options.aliases.length > 0) {
    throw new UsageError("--alias goes with ngz project add");
  }
  switch (sub) {
    case "add":
      return add(rest, options.aliases, vault, io);
    case "rename":
      return rename(rest, vault, io);
    case undefined:
      throw new UsageError("ngz project needs add or rename");
    default:
      throw new UsageError(`unknown project command "${sub}"`);
  }
}

async function add(args: string[], rawAliases: string[], vault: string, io: Io) {
  const [rawSlug, ...nameWords] = args;
  if (rawSlug === undefined) throw new UsageError("ngz project add needs a slug, e.g. atlas");
  const slug = withoutHash(rawSlug);
  checkSlug(slug);
  const name = nameWords.join(" ").trim() || slug;
  const aliases = unique(rawAliases.map((a) => a.trim()).filter((a) => a !== ""));
  const config = await checkConfig(vault);

  const existing = (await readProjects(vault)).projects.map((p) => p.data);
  const data: ProjectFrontmatter = { v: projectVersionFor(config.format), slug, name, aliases };
  const saved = await createProject(vault, data, "");
  io.out(`Added project ${slug}: ${name}`);
  io.out(`  ${saved.path}`);
  if (aliases.length > 0) io.out(`  aliases: ${aliases.join(", ")}`);
  for (const line of clashes(data, existing)) io.out(line);
  return (await updateIndex(vault, io, [saved.path])) ? EXIT.ok : EXIT.failed;
}

async function rename(args: string[], vault: string, io: Io) {
  if (args.length !== 2) {
    throw new UsageError("ngz project rename needs the old and the new slug, e.g. atlas orion");
  }
  const from = withoutHash(args[0] as string);
  const to = withoutHash(args[1] as string);
  checkSlug(to);
  await checkConfig(vault);

  const result = await renameProject(vault, from, to, io.now());
  io.out(`Renamed project ${from} to ${to}`);
  io.out(`  ${result.project}${result.aliasAdded ? ` (${from} kept as an alias)` : ""}`);
  io.out(`  ${count(result.entries.length, "entry", "entries")} changed`);
  if (result.related.length > 0) {
    const others = count(result.related.length, "other project", "other projects");
    io.out(`  related lists changed in ${others}`);
  }
  io.out(`  old file moved to ${result.trashed}`);
  io.out(`  list of changed files: ${result.backup}`);
  return (await updateIndex(vault, io)) ? EXIT.ok : EXIT.failed;
}

/** Names that would now match more than one project when typed after #. */
function clashes(added: ProjectFrontmatter, others: readonly ProjectFrontmatter[]): string[] {
  const lines: string[] = [];
  const names = (p: ProjectFrontmatter) => [p.slug, p.name, ...(p.aliases ?? [])];
  for (const mine of unique(names(added))) {
    const folded = foldForSearch(mine);
    const owners = others.filter((p) => names(p).some((n) => foldForSearch(n) === folded));
    if (owners.length > 0) {
      lines.push(
        `  note: "${mine}" also names ${owners.map((p) => p.slug).join(", ")}; #${mine} may not pick the one you mean`,
      );
    }
  }
  return lines;
}

function checkSlug(slug: string): void {
  if (!Slug.safeParse(slug).success) {
    throw new UsageError(
      `"${slug}" is not a slug: use a-z, 0-9 and single hyphens, at most 40 characters`,
    );
  }
}

/** Refuses a vault NGZ must not write to: a missing, broken or too-new ngz.yaml. */
async function checkConfig(vault: string): Promise<VaultConfig> {
  const config = await readVaultConfig(vault);
  if (!config.ok) {
    throw new NgzError(
      "VAULT_FILE_INVALID",
      `${config.problem.path}: ${config.problem.message}; nothing was changed`,
    );
  }
  return config.file.data;
}

/** Brings the index up to date; on failure warns and returns false (the files stay). */
async function updateIndex(vault: string, io: Io, paths?: string[]): Promise<boolean> {
  try {
    const index = VaultIndex.open(vault);
    try {
      if (index.fresh || paths === undefined) await index.refresh();
      else await index.update(paths);
    } finally {
      index.close();
    }
    return true;
  } catch (error) {
    io.err(
      `warning: the files are saved, but the index was not updated: ${error instanceof Error ? error.message : String(error)}`,
    );
    io.err(`  run "ngz reindex" to rebuild it`);
    return false;
  }
}

function withoutHash(text: string): string {
  return text.startsWith("#") ? text.slice(1) : text;
}

function unique(items: string[]): string[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = foldForSearch(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}
