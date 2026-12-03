// Node entry point for the built `ngz` command (vite.config.ts bundles it to build/ngz.js).
import { run } from "./main.js";

process.exitCode = await run(process.argv.slice(2), {
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
  cwd: process.cwd(),
  env: process.env,
  now: () => new Date(),
});
