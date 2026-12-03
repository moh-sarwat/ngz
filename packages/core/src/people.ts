// Adds new people to people.yaml (docs/VAULT_FORMAT.md §5): an `@handle` not yet listed is
// added with `name` equal to the handle. New people are appended as lines at the end, so the
// lines already there (comments, spacing, quoting) stay byte for byte as they were.
import { isDeepStrictEqual } from "node:util";
import { Handle, NgzError, PeopleFile, type Person } from "@ngz/contracts";
import { parseDocument, stringify } from "yaml";
import { writeAtomic } from "./atomic-write.js";
import { readText } from "./file-io.js";
import { normaliseText } from "./frontmatter.js";
import { resolveInVault } from "./vault-path.js";

/**
 * Adds every handle not yet in people.yaml, creating the file if needed, and returns the
 * handles added. Throws `VAULT_FILE_INVALID` (writing nothing) if people.yaml does not parse,
 * and `VAULT_FILE_CHANGED` if it changes while being saved.
 */
export async function addPeople(vault: string, handles: readonly string[]): Promise<string[]> {
  const target = resolveInVault(vault, "people.yaml");
  const current = await readText(target.abs, target.rel);
  const text = current === null ? "" : normaliseText(current.text);
  const people = readList(text, target.rel);

  const known = new Set(people.map((p) => p.handle));
  const added: Person[] = [];
  for (const handle of handles) {
    if (!Handle.safeParse(handle).success) {
      throw new NgzError("VAULT_DATA_INVALID", `"${handle}" is not a valid handle`);
    }
    if (known.has(handle)) continue;
    known.add(handle);
    added.push({ handle, name: handle });
  }
  if (added.length === 0) return [];

  const lines = added.map((p) => `- ${stringify(p, YAML_FLOW)}`).join("");
  const next = text === "" || text.endsWith("\n") ? text + lines : `${text}\n${lines}`;
  // Appending only works on a block list; anything else is left alone rather than rewritten.
  if (!isDeepStrictEqual(readList(next, target.rel), [...people, ...added])) {
    throw new NgzError(
      "VAULT_FILE_INVALID",
      `${target.rel} is not a plain list; add ${added.map((p) => p.handle).join(", ")} by hand`,
    );
  }

  if (current === null) {
    await writeAtomic(vault, target, next, "create");
  } else {
    const again = await readText(target.abs, target.rel);
    if (again === null || again.hash !== current.hash) {
      throw new NgzError("VAULT_FILE_CHANGED", `${target.rel} changed on disk since it was read`);
    }
    await writeAtomic(vault, target, next, "replace");
  }
  return added.map((p) => p.handle);
}

/** `{handle: sara, name: sara}` on one line, quoting a handle YAML would read as another type. */
const YAML_FLOW = { collectionStyle: "flow", flowCollectionPadding: false } as const;

function readList(text: string, rel: string): PeopleFile {
  if (text.trim() === "") return [];
  // Parsed as the reader does (read.ts), so both agree on what is valid.
  const doc = parseDocument(text);
  if (doc.errors.length > 0) {
    throw new NgzError("VAULT_FILE_INVALID", `${rel} does not parse; it is not rewritten`);
  }
  const result = PeopleFile.safeParse(doc.toJS());
  if (!result.success) {
    throw new NgzError("VAULT_FILE_INVALID", `${rel} breaks the format; it is not rewritten`);
  }
  return result.data;
}
