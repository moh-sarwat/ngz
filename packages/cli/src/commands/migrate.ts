// `ngz migrate [--yes]`: upgrades the vault to the format this NGZ writes (VAULT_FORMAT.md §11).
// Without --yes it only says what would change: the upgrade runs on the user's word.
import type { Problem } from "@ngz/contracts";
import { migrateVault, planMigration } from "@ngz/core";
import { EXIT, type ExitCode, type Io, UsageError } from "../io.js";

export interface MigrateOptions {
  yes: boolean;
}

export async function migrate(
  args: string[],
  options: MigrateOptions,
  vault: string,
  io: Io,
): Promise<ExitCode> {
  if (args.length > 0) throw new UsageError("ngz migrate takes no arguments");

  if (!options.yes) {
    const plan = await planMigration(vault);
    if (!plan.needed) {
      io.out(`The vault is format ${plan.from}, the newest; nothing to do`);
      listSkipped(plan.skipped, io);
      return EXIT.ok;
    }
    io.out(`ngz migrate --yes will upgrade the vault from format ${plan.from} to ${plan.to}:`);
    if (plan.from < plan.to) io.out(`  ngz.yaml: format ${plan.to}`);
    for (const path of plan.projects) io.out(`  ${path}: v: 2`);
    io.out(`Only version numbers change. Copies go to .ngz/backup/ first.`);
    io.out(`An older NGZ cannot write to the vault afterwards.`);
    listSkipped(plan.skipped, io);
    return EXIT.ok;
  }

  const result = await migrateVault(vault, io.now());
  if (!result.needed) {
    io.out(`The vault is format ${result.from}, the newest; nothing to do`);
  } else {
    io.out(`Upgraded the vault to format ${result.to}`);
    io.out(`  ${count(result.projects.length, "project file")} changed`);
    io.out(`  copies of the files as they were: ${result.backup}`);
  }
  listSkipped(result.skipped, io);
  return EXIT.ok;
}

/** Broken project files are left as they are; format 2 still reads them once fixed. */
function listSkipped(skipped: readonly Problem[], io: Io): void {
  if (skipped.length === 0) return;
  io.out(`Left as they are, since they do not parse (ngz doctor shows why):`);
  for (const problem of skipped) io.out(`  ${problem.path}`);
}

function count(n: number, one: string): string {
  return `${n} ${n === 1 ? one : `${one}s`}`;
}
