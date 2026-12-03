// The `ngz` command: reads the arguments, finds the vault and runs one command. Messages are
// English for now (ADR-0013); text typed by the user, in any script, is passed through as is.
import { parseArgs } from "node:util";
import { NgzError } from "@ngz/contracts";
import { add } from "./commands/add.js";
import { init } from "./commands/init.js";
import { reindex } from "./commands/reindex.js";
import { findVault } from "./find-vault.js";
import { EXIT, type ExitCode, type Io, UsageError } from "./io.js";

export const USAGE = `ngz: a project log in plain Markdown files

Usage:
  ngz init [folder]     Make a folder a vault (default: this folder)
  ngz add '<text>'      Log one line, e.g. ngz add '#atlas !b legal wants a review @sara'
  ngz reindex           Rebuild the search index in .ngz/

Options:
  --vault <folder>      The vault to use. Default: $NGZ_VAULT, else the nearest folder,
                        here or above, that holds ngz.yaml
  -h, --help            Show this help

Put the text in single quotes: shells treat # and ! specially.
Text starting with - goes after --, e.g. ngz add -- '-2d note'.`;

/** Runs one command line (without `node` and the script) and returns the exit code. */
export async function run(argv: readonly string[], io: Io): Promise<ExitCode> {
  try {
    const { values, positionals } = parseArgs({
      args: [...argv],
      options: {
        vault: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
      allowPositionals: true,
    });
    const [command, ...args] = positionals;
    if (values.help === true || command === "help") {
      io.out(USAGE);
      return EXIT.ok;
    }
    switch (command) {
      case undefined:
        io.err(USAGE);
        return EXIT.usage;
      case "init":
        return await init(args, values.vault, io);
      case "add":
        return await add(args, await findVault(values.vault, io), io);
      case "reindex":
        return await reindex(args, await findVault(values.vault, io), io);
      default:
        throw new UsageError(`unknown command "${command}"`);
    }
  } catch (error) {
    return report(error, io);
  }
}

function report(error: unknown, io: Io): ExitCode {
  if (error instanceof UsageError || isParseArgsError(error)) {
    io.err(`ngz: ${(error as Error).message}`);
    io.err(`Run "ngz --help" to see the commands.`);
    return EXIT.usage;
  }
  if (error instanceof NgzError) {
    io.err(`ngz: ${error.message} [${error.code}]`);
    return EXIT.failed;
  }
  // Not expected: show everything, so the bug can be reported.
  io.err(`ngz: unexpected error`);
  io.err(error instanceof Error ? (error.stack ?? error.message) : String(error));
  return EXIT.failed;
}

/** parseArgs throws a TypeError with an ERR_PARSE_ARGS_* code for an unknown or bad option. */
function isParseArgsError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && code.startsWith("ERR_PARSE_ARGS_");
}
