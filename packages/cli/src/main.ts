// The `ngz` command: reads the arguments, finds the vault and runs one command. Messages are
// English for now (ADR-0013); text typed by the user, in any script, is passed through as is.
import { parseArgs } from "node:util";
import { NgzError } from "@ngz/contracts";
import { add } from "./commands/add.js";
import { capture } from "./commands/capture.js";
import { doctor } from "./commands/doctor.js";
import { init } from "./commands/init.js";
import { ls } from "./commands/ls.js";
import { migrate } from "./commands/migrate.js";
import { project } from "./commands/project.js";
import { reindex } from "./commands/reindex.js";
import { findVault } from "./find-vault.js";
import { EXIT, type ExitCode, type Io, UsageError } from "./io.js";

export const USAGE = `ngz: a project log in plain Markdown files

Usage:
  ngz init [folder]     Make a folder a vault (default: this folder)
  ngz add '<text>'      Log one line, e.g. ngz add '#atlas !b legal wants a review @sara'
  ngz ls                List every entry, newest first
    --project <name>    Only this project's entries (slug or alias)
    --open              Only open loops, oldest first
  ngz doctor            Check every vault file and list its Problems
                        (exits 1 when there are any)
  ngz reindex           Rebuild the search index in .ngz/
  ngz migrate           Show what upgrading the vault to the newest format changes
    --yes               Upgrade it; copies go to .ngz/backup/ first
  ngz project add <slug> ['<name>']
                        Add a project, e.g. ngz project add atlas 'Atlas launch'
    --alias <name>      Another name for it, any script (repeat for more)
  ngz project rename <old> <new>
                        Change a project's slug in its file and every entry;
                        the old slug stays as an alias
  ngz capture           Open NGZ's quick-capture window, starting NGZ if needed;
                        bind it to a keyboard shortcut (GNOME on Wayland).
                        Uses the NGZ opened last, or the program in $NGZ_APP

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
        project: { type: "string" },
        open: { type: "boolean" },
        alias: { type: "string", multiple: true },
        yes: { type: "boolean" },
      },
      allowPositionals: true,
    });
    const [command, ...args] = positionals;
    if (values.help === true || command === "help") {
      io.out(USAGE);
      return EXIT.ok;
    }
    if (command !== "ls" && (values.project !== undefined || values.open !== undefined)) {
      throw new UsageError(`--project and --open go with ngz ls`);
    }
    if (command !== "project" && values.alias !== undefined) {
      throw new UsageError(`--alias goes with ngz project add`);
    }
    if (command !== "migrate" && values.yes !== undefined) {
      throw new UsageError(`--yes goes with ngz migrate`);
    }
    switch (command) {
      case undefined:
        io.err(USAGE);
        return EXIT.usage;
      case "init":
        return await init(args, values.vault, io);
      case "add":
        return await add(args, await findVault(values.vault, io), io);
      case "ls":
        return await ls(
          args,
          { project: values.project, open: values.open },
          await findVault(values.vault, io),
          io,
        );
      case "capture":
        return await capture(args, values.vault, io);
      case "doctor":
        return await doctor(args, await findVault(values.vault, io), io);
      case "migrate":
        return await migrate(
          args,
          { yes: values.yes === true },
          await findVault(values.vault, io),
          io,
        );
      case "reindex":
        return await reindex(args, await findVault(values.vault, io), io);
      case "project":
        return await project(
          args,
          { aliases: values.alias ?? [] },
          await findVault(values.vault, io),
          io,
        );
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
