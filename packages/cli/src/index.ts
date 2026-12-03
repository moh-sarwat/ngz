// @ngz/cli: The ngz command-line tool. `bin.ts` is the entry point; `run` is for tests and
// for anything that wants to run a command line in-process.
export { EXIT, type ExitCode, type Io } from "./io.js";
export { run, USAGE } from "./main.js";
