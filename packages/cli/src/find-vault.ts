// Which vault a command works on (ADR-0013): `--vault`, else $NGZ_VAULT, else the nearest
// folder at or above the working folder that holds ngz.yaml, as git finds a repository.
import { access } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { NgzError } from "@ngz/contracts";
import type { Io } from "./io.js";

export async function findVault(flag: string | undefined, io: Io): Promise<string> {
  const given = flag ?? io.env.NGZ_VAULT;
  if (given !== undefined && given !== "") {
    const vault = resolve(io.cwd, given);
    if (await hasConfig(vault)) return vault;
    const from = flag === undefined ? "NGZ_VAULT" : "--vault";
    throw new NgzError("VAULT_NOT_FOUND", `${vault} (from ${from}) is not a vault: no ngz.yaml`);
  }
  let dir = resolve(io.cwd);
  for (;;) {
    if (await hasConfig(dir)) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new NgzError(
    "VAULT_NOT_FOUND",
    `no vault here or above ${resolve(io.cwd)}; run "ngz init" or pass --vault <folder>`,
  );
}

async function hasConfig(dir: string): Promise<boolean> {
  try {
    await access(join(dir, "ngz.yaml"));
    return true;
  } catch (cause) {
    const code = (cause as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return false;
    throw new NgzError("VAULT_READ_FAILED", `could not look for ngz.yaml in ${dir}`, { cause });
  }
}
