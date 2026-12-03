// `ngz doctor`: read every vault file now and print its Problems, grouped by file. Exits 1
// when there are any, so a script can check a vault. Then brings the index up to date.
import type { Problem } from "@ngz/contracts";
import { scanVault, VaultIndex } from "@ngz/core";
import { EXIT, type ExitCode, type Io, UsageError } from "../io.js";

export async function doctor(args: string[], vault: string, io: Io): Promise<ExitCode> {
  if (args.length > 0) throw new UsageError("ngz doctor takes no arguments");
  const scan = await scanVault(vault);

  const byPath = new Map<string, Problem[]>();
  for (const problem of scan.problems) {
    byPath.set(problem.path, [...(byPath.get(problem.path) ?? []), problem]);
  }
  for (const [path, problems] of byPath) {
    io.out(path);
    for (const p of problems) io.out(`  ${p.code}: ${p.message}`);
  }

  const checked = `${count(scan.entries.length, "entry", "entries")} and ${count(scan.projects.length, "project", "projects")}`;
  if (scan.problems.length === 0) {
    io.out(`No problems. Checked ${checked}.`);
  } else {
    io.out(
      `${count(scan.problems.length, "problem", "problems")} in ` +
        `${count(byPath.size, "file", "files")}. Checked ${checked}.`,
    );
  }

  let indexed = true;
  try {
    const index = VaultIndex.open(vault);
    try {
      await index.refresh();
    } finally {
      index.close();
    }
  } catch (error) {
    indexed = false;
    io.err(
      `warning: the index was not updated: ${error instanceof Error ? error.message : String(error)}`,
    );
    io.err(`  run "ngz reindex" to rebuild it`);
  }
  return scan.problems.length === 0 && indexed ? EXIT.ok : EXIT.failed;
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}
