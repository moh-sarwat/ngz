// Changes a project's slug (docs/VAULT_FORMAT.md §4, ADR-0015): copies the project file to
// its new name with the old slug kept as an alias, writes a backup list to .ngz/renames/,
// sets `project` in every entry that names it, then moves the old project file to .trash/.
// It refuses before writing anything if an entry file that may name the project does not
// parse, since such a file is never rewritten. Run again after a crash, it finishes the job.
import { NgzError, Slug } from "@ngz/contracts";
import { writeAtomic } from "./atomic-write.js";
import { readText } from "./file-io.js";
import { readEntry, readProject } from "./read.js";
import { foldForSearch } from "./search-text.js";
import { moveToTrash } from "./trash.js";
import { compare, listMarkdown, mapLimit } from "./vault-files.js";
import { resolveInVault } from "./vault-path.js";
import { copyProjectAs, type ReadStamp, updateEntry } from "./write.js";

export interface RenameResult {
  /** The new project file, e.g. `projects/orion.md`. */
  project: string;
  /** Where the old project file went, e.g. `.trash/projects/atlas.md`. */
  trashed: string;
  /** Entry files whose `project` was changed, by path. */
  entries: string[];
  /** The backup list, e.g. `.ngz/renames/20261203T071430_atlas_orion.json` (UTC). */
  backup: string;
  /** Whether the old slug was added to the project's aliases. */
  aliasAdded: boolean;
}

/** The contents of a backup list: enough to see, or undo by hand, what a rename changed. */
export interface RenameBackup {
  from: string;
  to: string;
  started: string;
  /** The old project file; it is moved to .trash/ at the end. */
  project: string;
  /** Entry files that named `from` when the rename started. */
  entries: string[];
}

/**
 * Renames project `from` to `to`. Throws `VAULT_DATA_INVALID` for a bad slug,
 * `VAULT_FILE_NOT_FOUND` when there is no such project, `VAULT_FILE_EXISTS` when `to` is
 * taken, and `VAULT_FILE_INVALID` when an entry file that may name `from` does not parse.
 */
export async function renameProject(
  vault: string,
  from: string,
  to: string,
  now: Date = new Date(),
): Promise<RenameResult> {
  if (!Slug.safeParse(to).success) {
    throw new NgzError(
      "VAULT_DATA_INVALID",
      `"${to}" is not a slug: use a-z, 0-9 and single hyphens, at most 40 characters`,
    );
  }
  if (from === to) throw new NgzError("VAULT_DATA_INVALID", `the project is already ${to}`);
  if (!Slug.safeParse(from).success) {
    throw new NgzError("VAULT_FILE_NOT_FOUND", `there is no project "${from}"`);
  }

  const read = await readProject(vault, `projects/${from}.md`);
  if (!read.ok) {
    if (read.problem.code === "FILE_MISSING") {
      throw new NgzError("VAULT_FILE_NOT_FOUND", `there is no project "${from}"`);
    }
    throw new NgzError(
      "VAULT_FILE_INVALID",
      `${read.problem.path} does not parse (${read.problem.message}); nothing was changed`,
    );
  }
  const project = read.file;

  const { named, broken } = await entriesNaming(vault, from);
  if (broken.length > 0) {
    throw new NgzError(
      "VAULT_FILE_INVALID",
      `these entry files may name ${from} but do not parse, so they cannot be changed: ` +
        `${broken.join(", ")}. Fix them (ngz doctor lists them) and run the rename again; ` +
        `nothing was changed`,
    );
  }

  // Fails here, before any entry is touched, if `to` is taken by another project.
  const aliases = project.data.aliases ?? [];
  const aliasAdded = !aliases.some((a) => foldForSearch(a) === foldForSearch(from));
  const copied = await copyProjectAs(vault, project, to, {
    set: aliasAdded ? { aliases: [...aliases, from] } : {},
  });
  const backup = await writeBackup(vault, {
    from,
    to,
    started: now.toISOString(),
    project: project.path,
    entries: named.map((e) => e.path),
  });

  const failed: string[] = [];
  await mapLimit(named, async (entry) => {
    try {
      await updateEntry(vault, entry, { set: { project: to } });
    } catch (error) {
      if (!(error instanceof NgzError)) throw error;
      failed.push(`${entry.path} (${error.message})`);
    }
  });
  if (failed.length > 0) {
    throw new NgzError(
      "VAULT_FILE_CHANGED",
      `${failed.length} entry files were not changed: ${failed.sort().join(", ")}. ` +
        `Run the rename again to finish it; ${project.path} is kept until then`,
    );
  }

  const trashed = await moveToTrash(vault, project.path);
  return {
    project: copied.path,
    trashed: trashed.to,
    entries: named.map((e) => e.path),
    backup,
    aliasAdded,
  };
}

/**
 * Entry files whose `project` is `slug`, and entry files that do not parse but have a line
 * that looks like `project: <slug>` (they may name it; the rename cannot tell).
 */
async function entriesNaming(
  vault: string,
  slug: string,
): Promise<{ named: ReadStamp[]; broken: string[] }> {
  const looksNamed = new RegExp(`^\\s*project\\s*:\\s*["']?${slug}["']?\\s*(?:#.*)?$`, "m");
  const named: ReadStamp[] = [];
  const broken: string[] = [];
  const paths = await listMarkdown(vault, "entries");
  await mapLimit(paths, async (path) => {
    const result = await readEntry(vault, path);
    if (result.ok) {
      if (result.file.data.project === slug) named.push({ path, hash: result.file.hash });
      return;
    }
    const { abs, rel } = resolveInVault(vault, path);
    const raw = await readText(abs, rel);
    if (raw !== null && looksNamed.test(raw.text)) broken.push(path);
  });
  named.sort((a, b) => compare(a.path, b.path));
  broken.sort(compare);
  return { named, broken };
}

/** Writes the backup list to `.ngz/renames/<time>_<from>_<to>.json`; returns its path. */
async function writeBackup(vault: string, backup: RenameBackup): Promise<string> {
  const stamp = backup.started.slice(0, 19).replaceAll(":", "").replaceAll("-", "");
  const base = `.ngz/renames/${stamp}_${backup.from}_${backup.to}`;
  const text = `${JSON.stringify(backup, null, 2)}\n`;
  for (let copy = 1; ; copy++) {
    const target = resolveInVault(vault, `${base}${copy === 1 ? "" : `~${copy}`}.json`);
    try {
      await writeAtomic(vault, target, text, "create");
      return target.rel;
    } catch (error) {
      if (!(error instanceof NgzError) || error.code !== "VAULT_FILE_EXISTS" || copy >= 100) {
        throw error;
      }
    }
  }
}
