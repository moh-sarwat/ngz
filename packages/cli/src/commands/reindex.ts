// `ngz reindex`: rebuild .ngz/index.sqlite from the vault files.
import { VaultIndex } from "@ngz/core";
import { EXIT, type ExitCode, type Io, UsageError } from "../io.js";

export async function reindex(args: string[], vault: string, io: Io): Promise<ExitCode> {
  if (args.length > 0) throw new UsageError("ngz reindex takes no arguments");
  const started = performance.now();
  const index = VaultIndex.open(vault);
  try {
    const counts = await index.reindex();
    const ms = Math.round(performance.now() - started);
    io.out(
      `Indexed ${count(counts.entries, "entry", "entries")} and ` +
        `${count(counts.projects, "project", "projects")} in ${ms} ms` +
        (counts.unparsed > 0 ? `; ${count(counts.unparsed, "file", "files")} did not parse` : ""),
    );
    if (counts.problems > 0) {
      io.out(`${count(counts.problems, "problem", "problems")}; run "ngz doctor" to see them`);
    }
  } finally {
    index.close();
  }
  return EXIT.ok;
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}
