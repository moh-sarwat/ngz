// Node entry point for the built `ngz` command (vite.config.ts bundles it to build/ngz.js).
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { run } from "./main.js";

/** Starts a program apart from this one, so it runs on after `ngz` exits. */
function launch(exec: string, args: readonly string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(exec, [...args], { detached: true, stdio: "ignore" });
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}

process.exitCode = await run(process.argv.slice(2), {
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
  cwd: process.cwd(),
  env: process.env,
  now: () => new Date(),
  platform: process.platform,
  home: homedir(),
  launch,
});
