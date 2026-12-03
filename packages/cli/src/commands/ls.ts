// `ngz ls [--project <name>] [--open]`: every entry newest first, or open loops oldest first,
// one line each. Reads the index after re-reading any file changed outside NGZ.
import type { EntrySummary } from "@ngz/contracts";
import { foldForSearch, readProjects, VaultIndex } from "@ngz/core";
import { EXIT, type ExitCode, type Io, UsageError } from "../io.js";

export interface LsOptions {
  /** A project's slug or alias, with or without `#`. */
  project?: string | undefined;
  /** Only open loops. */
  open?: boolean | undefined;
}

/** Characters of the body shown on each line. */
const BODY_WIDTH = 72;

export async function ls(
  args: string[],
  options: LsOptions,
  vault: string,
  io: Io,
): Promise<ExitCode> {
  if (args.length > 0) throw new UsageError("ngz ls takes no arguments; use --project <name>");
  const project =
    options.project === undefined ? undefined : await findProject(vault, options.project);

  const index = VaultIndex.open(vault);
  let entries: EntrySummary[];
  try {
    await index.refresh();
    const query = project === undefined ? {} : { project };
    entries = options.open === true ? index.openLoops(query) : index.entries(query);
  } finally {
    index.close();
  }

  if (entries.length === 0) {
    io.out(options.open === true ? "No open loops." : "No entries.");
    return EXIT.ok;
  }
  const typeWidth = Math.max(...entries.map((e) => e.type.length));
  const projectWidth = Math.max(...entries.map((e) => projectLabel(e).length));
  for (const entry of entries) {
    io.out(
      [
        entry.occurred.slice(0, 16).replace("T", " "),
        entry.type.padEnd(typeWidth),
        projectLabel(entry).padEnd(projectWidth),
        details(entry),
      ].join("  "),
    );
  }
  return EXIT.ok;
}

/** The slug of the project named by slug or alias, matched as search matches names. */
async function findProject(vault: string, name: string): Promise<string> {
  const wanted = foldForSearch(name.replace(/^#/, ""));
  const { projects } = await readProjects(vault);
  const found = projects.filter(({ data }) =>
    [data.slug, data.name, ...(data.aliases ?? [])].some((n) => foldForSearch(n) === wanted),
  );
  const slugs = [...new Set(found.map((p) => p.data.slug))];
  if (slugs.length === 1) return slugs[0] as string;
  if (slugs.length > 1) {
    throw new UsageError(`"${name}" names more than one project: ${slugs.join(", ")}`);
  }
  const all = projects.map((p) => p.data.slug).sort();
  throw new UsageError(
    `no project named "${name}"${all.length > 0 ? `; projects: ${all.join(", ")}` : ""}`,
  );
}

function projectLabel(entry: EntrySummary): string {
  return entry.project ?? "(inbox)";
}

/** The body's first line, shortened (its @mentions stay in it), then the due date. */
function details(entry: EntrySummary): string {
  const line = entry.body.split(/\r?\n/).find((l) => l.trim() !== "") ?? "";
  const chars = [...line.trim()];
  const parts = [
    chars.length > BODY_WIDTH ? `${chars.slice(0, BODY_WIDTH - 1).join("")}…` : chars.join(""),
  ];
  if (entry.due !== undefined) parts.push(`due ${entry.due}`);
  return parts.filter((p) => p !== "").join(" · ");
}
