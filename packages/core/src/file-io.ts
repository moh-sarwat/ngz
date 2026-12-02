// Helpers shared by read.ts and write.ts. Internal: not exported from the package.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { NgzError } from "@ngz/contracts";
import type { z } from "zod";

/** SHA-256 of a file's bytes, as hex. */
export function hashBytes(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Reads bytes and their hash; null when the file does not exist. */
export async function readText(
  abs: string,
  rel: string,
): Promise<{ text: string; hash: string } | null> {
  let bytes: Buffer;
  try {
    bytes = await readFile(abs);
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new NgzError("VAULT_READ_FAILED", `could not read ${rel}`, { cause });
  }
  return { text: bytes.toString("utf8"), hash: hashBytes(bytes) };
}

/** `people.0.handle: must be …; v: …` — one line per zod issue. */
export function describeIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.length > 0 ? issue.path.join(".") : "(file)"}: ${issue.message}`)
    .join("; ");
}
