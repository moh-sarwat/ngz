// `ngz init [folder]`: make a folder a vault.
import { resolve } from "node:path";
import { initVault } from "@ngz/core";
import { EXIT, type ExitCode, type Io, UsageError } from "../io.js";

export async function init(
  args: string[],
  vaultFlag: string | undefined,
  io: Io,
): Promise<ExitCode> {
  if (args.length > 1) throw new UsageError("ngz init takes one folder");
  if (args[0] !== undefined && vaultFlag !== undefined) {
    throw new UsageError("give the folder or --vault, not both");
  }
  const folder = resolve(io.cwd, args[0] ?? vaultFlag ?? ".");
  const written = await initVault(folder);
  io.out(`Created a vault in ${folder}`);
  for (const file of written) io.out(`  ${file}`);
  io.out(`Next: ngz add '#project !type what happened'`);
  return EXIT.ok;
}
