// Upgrades a vault to the format this build writes (docs/VAULT_FORMAT.md §11, ADR-0027).
// Format 1 → 2 rewrites nothing but versions: `v: 2` in each project file, then `format: 2`
// in ngz.yaml, last, so a crash leaves a vault that still says format 1 and a run again
// finishes the job. Every file is copied to .ngz/backup/ before anything is changed. A
// project file that does not parse is never rewritten: it is left at v: 1, which format 2
// still reads, and listed.

import { mkdir } from "node:fs/promises";
import {
  NgzError,
  PROJECT_VERSION,
  type Problem,
  VAULT_FORMAT_VERSION,
  type VaultFormat,
} from "@ngz/contracts";
import { isScalar, parseDocument } from "yaml";
import { writeAtomic } from "./atomic-write.js";
import { readBytes } from "./file-io.js";
import { readProject, readVaultConfig } from "./read.js";
import { compare, listMarkdown, mapLimit } from "./vault-files.js";
import { resolveInVault } from "./vault-path.js";
import { type ReadStamp, updateProject } from "./write.js";

/** What `migrateVault` would change; `planMigration` reads it without writing. */
export interface MigrationPlan {
  /** The vault's format now. */
  from: VaultFormat;
  /** The format it will have: the newest this build writes. */
  to: VaultFormat;
  /** Project files to be set to `v: 2`, sorted. */
  projects: string[];
  /** Project files that do not parse, so they are left as they are. */
  skipped: Problem[];
  /** False when the vault is already up to date: nothing would be written. */
  needed: boolean;
}

export interface MigrationResult extends MigrationPlan {
  /** The folder holding the copies made first, e.g. `.ngz/backup/20261207T091500_format-2`;
   *  null when nothing was needed. */
  backup: string | null;
}

/** Reads what an upgrade would change. Throws `VAULT_FILE_INVALID` if ngz.yaml can't be used. */
export async function planMigration(vault: string): Promise<MigrationPlan> {
  return (await readPlan(vault)).plan;
}

/**
 * Upgrades the vault: copies ngz.yaml and the project files it changes to a backup folder,
 * sets each project file to `v: 2`, then ngz.yaml to `format: 2`. Throws `VAULT_FILE_INVALID`
 * if ngz.yaml can't be used, and `VAULT_FILE_CHANGED` if a file changed while it ran (the
 * vault then still says its old format; run it again).
 */
export async function migrateVault(
  vault: string,
  now: Date = new Date(),
): Promise<MigrationResult> {
  const { plan, config, stamps } = await readPlan(vault);
  if (!plan.needed) return { ...plan, backup: null };

  const toUpgrade = plan.from < plan.to ? [config, ...stamps] : stamps;
  const backup = await writeBackup(vault, toUpgrade, plan.to, now);

  const failed: string[] = [];
  await mapLimit(stamps, async (stamp) => {
    try {
      await updateProject(vault, stamp, { set: { v: PROJECT_VERSION } });
    } catch (error) {
      if (!(error instanceof NgzError)) throw error;
      failed.push(`${stamp.path} (${error.message})`);
    }
  });
  if (failed.length > 0) {
    throw new NgzError(
      "VAULT_FILE_CHANGED",
      `${failed.length} project files were not upgraded: ${failed.sort(compare).join(", ")}. ` +
        `The vault is still format ${plan.from}; run the upgrade again. Copies are in ${backup}`,
    );
  }

  if (plan.from < plan.to) await setFormat(vault, config, plan.to);
  return { ...plan, backup };
}

async function readPlan(
  vault: string,
): Promise<{ plan: MigrationPlan; config: ReadStamp; stamps: ReadStamp[] }> {
  const read = await readVaultConfig(vault);
  if (!read.ok) {
    throw new NgzError(
      "VAULT_FILE_INVALID",
      `${read.problem.path}: ${read.problem.message}; nothing was changed`,
    );
  }
  const from = read.file.data.format;
  const stamps: ReadStamp[] = [];
  const skipped: Problem[] = [];
  const paths = await listMarkdown(vault, "projects");
  await mapLimit(paths, async (path) => {
    const project = await readProject(vault, path);
    if (!project.ok) skipped.push(project.problem);
    else if (project.file.data.v < PROJECT_VERSION) {
      stamps.push({ path, hash: project.file.hash });
    }
  });
  stamps.sort((a, b) => compare(a.path, b.path));
  skipped.sort((a, b) => compare(a.path, b.path));
  // A project left at v: 1 by an earlier run (it changed meanwhile) is upgraded by a run
  // again, even though ngz.yaml already says format 2.
  const needed = from < VAULT_FORMAT_VERSION || stamps.length > 0;
  return {
    plan: {
      from,
      to: VAULT_FORMAT_VERSION,
      projects: stamps.map((s) => s.path),
      skipped,
      needed,
    },
    config: { path: read.file.path, hash: read.file.hash },
    stamps,
  };
}

/**
 * Copies each file, byte for byte, to `.ngz/backup/<time>_format-<to>/<its path>`. Throws
 * `VAULT_FILE_CHANGED` if a file is not what was read, before anything in the vault changes.
 */
async function writeBackup(
  vault: string,
  files: readonly ReadStamp[],
  to: VaultFormat,
  now: Date,
): Promise<string> {
  const stamp = now.toISOString().slice(0, 19).replaceAll(":", "").replaceAll("-", "");
  const folder = await newFolder(vault, `.ngz/backup/${stamp}_format-${to}`);
  for (const file of files) {
    const { abs, rel } = resolveInVault(vault, file.path);
    const read = await readBytes(abs, rel);
    if (read === null || read.hash !== file.hash) {
      throw new NgzError(
        "VAULT_FILE_CHANGED",
        `${rel} changed on disk since it was read; nothing was upgraded, run it again`,
      );
    }
    await writeAtomic(vault, resolveInVault(vault, `${folder}/${rel}`), read.bytes, "create");
  }
  return folder;
}

/** Creates `base`, or `base~2`, `base~3`… when taken, so two upgrades never mix copies. */
async function newFolder(vault: string, base: string): Promise<string> {
  const parent = resolveInVault(vault, base.slice(0, base.lastIndexOf("/")));
  try {
    await mkdir(parent.abs, { recursive: true });
    for (let copy = 1; copy <= 100; copy++) {
      const folder = `${base}${copy === 1 ? "" : `~${copy}`}`;
      try {
        await mkdir(resolveInVault(vault, folder).abs);
        return folder;
      } catch (cause) {
        if ((cause as NodeJS.ErrnoException).code !== "EEXIST") throw cause;
      }
    }
  } catch (cause) {
    throw new NgzError("VAULT_WRITE_FAILED", `could not create a folder in ${parent.rel}`, {
      cause,
    });
  }
  throw new NgzError("VAULT_WRITE_FAILED", `too many backups named ${base} in ${parent.rel}`);
}

/**
 * Sets `format` in ngz.yaml, changing only the number: comments, spacing and every other
 * setting stay exactly as written. Throws `VAULT_FILE_CHANGED` if it changed since it was read.
 */
async function setFormat(vault: string, config: ReadStamp, to: VaultFormat): Promise<void> {
  const target = resolveInVault(vault, config.path);
  const read = await readBytes(target.abs, target.rel);
  if (read === null || read.hash !== config.hash) {
    throw new NgzError(
      "VAULT_FILE_CHANGED",
      `${target.rel} changed on disk since it was read; the project files are upgraded, ` +
        `run it again to finish`,
    );
  }
  const text = read.bytes.toString("utf8");
  const node = parseDocument(text).get("format", true);
  // readVaultConfig accepted the file, so `format` is a plain number here.
  if (!isScalar(node) || node.range == null) {
    throw new NgzError("VAULT_FILE_INVALID", `${target.rel} has no format number to change`);
  }
  const [start, end] = node.range;
  const next = `${text.slice(0, start)}${to}${text.slice(end)}`;
  await writeAtomic(vault, target, next, "replace");
}
