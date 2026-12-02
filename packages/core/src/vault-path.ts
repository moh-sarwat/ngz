// Turns a vault-relative path into an absolute one, refusing paths that leave the vault.
import { isAbsolute, relative, resolve, sep } from "node:path";
import { NgzError } from "@ngz/contracts";

export interface VaultPath {
  /** Absolute path on this machine. */
  abs: string;
  /** Path from the vault root with `/` separators, as shown in Problems. */
  rel: string;
}

/**
 * Resolves `rel` (either separator) inside `vault`. Throws `VAULT_PATH_OUTSIDE` for a path
 * that escapes the vault (`../x`, an absolute path elsewhere) or names the vault itself.
 */
export function resolveInVault(vault: string, rel: string): VaultPath {
  const root = resolve(vault);
  const abs = resolve(root, rel);
  const fromRoot = relative(root, abs);
  if (
    fromRoot === "" ||
    fromRoot === ".." ||
    fromRoot.startsWith(`..${sep}`) ||
    isAbsolute(fromRoot)
  ) {
    throw new NgzError("VAULT_PATH_OUTSIDE", `path is outside the vault: ${rel}`);
  }
  return { abs, rel: fromRoot.split(sep).join("/") };
}
