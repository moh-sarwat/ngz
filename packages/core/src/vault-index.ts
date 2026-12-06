// The search index, .ngz/index.sqlite (docs/VAULT_FORMAT.md §9, ADR-0008). It is derived
// from the vault and disposable: when its schema is out of date or the file is damaged, it
// is thrown away and rebuilt. Rows are keyed by file path, not by id, because two files can
// share an id until the user fixes it (ADR-0007).
//
// A full reindex and an update of a few paths run the same code: the files named are read
// and their rows replaced, then the small YAML files are read again and the checks across
// files rerun over what the index holds. So an update leaves the index exactly as a full
// reindex would.
//
// The index also keeps each file's modified time and size as it read them, so refresh() can
// find files changed outside NGZ (a hand edit, a sync, a git pull) by looking, not reading.
import { mkdirSync, rmSync } from "node:fs";
import { stat } from "node:fs/promises";
import {
  DEFAULT_TYPES,
  type EntryFrontmatter,
  type EntrySummary,
  NgzError,
  type PeopleFile,
  type Problem,
  ProblemCode,
  type ProjectFrontmatter,
  type ProjectState,
  type TypesFile,
} from "@ngz/contracts";
import Database from "better-sqlite3";
import { z } from "zod";
import {
  type DayQuery,
  type EntriesQuery,
  type OpenLoopsQuery,
  queryDayEntries,
  queryEntries,
  queryInbox,
  queryLastLogged,
  queryNewestEntry,
  queryOpenLoops,
  queryProjectStates,
  querySearchEntries,
} from "./derived-state.js";
import { readText } from "./file-io.js";
import {
  type MarkdownFile,
  type ReadResult,
  readEntry,
  readPeople,
  readProject,
  readTypes,
  readVaultConfig,
} from "./read.js";
import { type CheckedEntry, type CheckedProject, checkAcrossFiles } from "./scan.js";
import { ftsQuery, indexText } from "./search-text.js";
import { compare, listMarkdown, mapLimit, markdownKind } from "./vault-files.js";
import { resolveInVault } from "./vault-path.js";

/** Bump when the schema changes: an index with another version is rebuilt from the vault. */
export const INDEX_SCHEMA_VERSION = 5;

const SCHEMA = `
CREATE TABLE entries (
  path TEXT PRIMARY KEY,
  id TEXT NOT NULL,
  type TEXT NOT NULL,
  project TEXT,
  occurred TEXT NOT NULL,
  occurred_ms INTEGER NOT NULL,
  created TEXT NOT NULL,
  created_ms INTEGER NOT NULL,
  edited TEXT,
  people TEXT NOT NULL,
  owner TEXT,
  due TEXT,
  resolves TEXT,
  meeting TEXT,
  status TEXT,
  tags TEXT NOT NULL,
  source TEXT NOT NULL,
  body TEXT NOT NULL,
  hash TEXT
) STRICT;
CREATE INDEX entries_id ON entries (id);
CREATE INDEX entries_project ON entries (project, occurred_ms);
CREATE INDEX entries_occurred ON entries (occurred_ms);
CREATE INDEX entries_created ON entries (created_ms);
CREATE INDEX entries_resolves ON entries (resolves);
CREATE TABLE projects (
  path TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  aliases TEXT NOT NULL,
  owner TEXT,
  archived INTEGER NOT NULL,
  body TEXT NOT NULL,
  hash TEXT
) STRICT;
-- across = 1 for Problems found by the checks across files, which are redone on every
-- change; 0 for a file that could not be read, which changes only when that file does.
CREATE TABLE problems (
  path TEXT NOT NULL,
  code TEXT NOT NULL,
  message TEXT NOT NULL,
  across INTEGER NOT NULL
) STRICT;
CREATE INDEX problems_path ON problems (path);
-- Entry types that stay open until resolved: from types.yaml, or the built-in list while
-- types.yaml is unusable (ADR-0009). Rewritten on every change, like the checks.
CREATE TABLE loop_types (key TEXT PRIMARY KEY) STRICT;
-- Every entry, project and vault YAML file read, with its modified time and size as seen
-- just before it was read. A file absent from disk has no row.
CREATE TABLE files (
  path TEXT PRIMARY KEY,
  mtime_ms REAL NOT NULL,
  size INTEGER NOT NULL
) STRICT;
CREATE VIRTUAL TABLE search USING fts5 (
  path UNINDEXED,
  kind UNINDEXED,
  text,
  tokenize = 'unicode61 remove_diacritics 2'
);
`;

/** What a search hit is: a usable entry or project, or a file NGZ could not parse. */
export type SearchKind = "entry" | "project" | "unparsed";

export interface SearchHit {
  /** Path from the vault root, `/` separators. */
  path: string;
  kind: SearchKind;
}

/** What searchEntries() found. */
export interface EntrySearch {
  /** The newest matching entries, newest first. */
  entries: EntrySummary[];
  /** Every matching entry, including those past the limit. */
  total: number;
  /** Entry files that match but could not be parsed (they are on the Problems list). */
  unreadable: number;
}

export interface ReindexCounts {
  entries: number;
  projects: number;
  /** Entry and project files that do not parse; their text is still searchable. */
  unparsed: number;
  problems: number;
}

/** What refresh() found and re-read. */
export interface RefreshResult {
  /** Files added, changed or removed since the index last read them. */
  changed: number;
  /** True when it rebuilt the whole index instead of updating those files. */
  rebuilt: boolean;
}

/** More changed files than this and refresh() rebuilds instead: one listing beats many. */
const REBUILD_OVER = 200;

/** A file's modified time and size, as stat gives them. */
interface Stamp {
  path: string;
  mtimeMs: number;
  size: number;
}

/** SQLite result codes meaning the file is not a usable database. */
const DAMAGED = new Set(["SQLITE_NOTADB", "SQLITE_CORRUPT"]);

/** The YAML files every change rereads: they are small, and the checks depend on them. */
const VAULT_YAML = ["ngz.yaml", "types.yaml", "people.yaml"];

/** One entry or project file as read from disk. */
type ReadFile =
  | { kind: "entry"; file: MarkdownFile<EntryFrontmatter> }
  | { kind: "project"; file: MarkdownFile<ProjectFrontmatter> }
  | { kind: "problem"; problem: Problem; text: string | null };

interface VaultYaml {
  types: TypesFile | null;
  people: PeopleFile | null;
  problems: Problem[];
}

const StringList = z.array(z.string());

export class VaultIndex {
  /**
   * True when the index was just created empty (first run, a schema change, or a damaged
   * file): call reindex() before searching.
   */
  readonly fresh: boolean;

  private readonly insert: Record<
    "entry" | "project" | "problem" | "search" | "loopType" | "file",
    Database.Statement
  >;
  /** Reindexes and updates run one at a time, so a slow read can't overwrite a newer one. */
  private queue: Promise<unknown> = Promise.resolve();

  private constructor(
    private readonly vault: string,
    private readonly db: Database.Database,
    fresh: boolean,
  ) {
    this.fresh = fresh;
    this.insert = {
      entry: db.prepare(
        `INSERT INTO entries VALUES (
          @path, @id, @type, @project, @occurred, @occurredMs, @created, @createdMs, @edited, @people,
          @owner, @due, @resolves, @meeting, @status, @tags, @source, @body, @hash)`,
      ),
      project: db.prepare("INSERT INTO projects VALUES (?, ?, ?, ?, ?, ?, ?, ?)"),
      problem: db.prepare("INSERT INTO problems VALUES (?, ?, ?, ?)"),
      search: db.prepare("INSERT INTO search VALUES (?, ?, ?)"),
      loopType: db.prepare("INSERT INTO loop_types VALUES (?)"),
      file: db.prepare("INSERT OR REPLACE INTO files VALUES (?, ?, ?)"),
    };
  }

  /** Opens the vault's index, creating or rebuilding the file when needed. */
  static open(vault: string): VaultIndex {
    const dir = resolveInVault(vault, ".ngz").abs;
    const file = resolveInVault(vault, ".ngz/index.sqlite").abs;
    try {
      mkdirSync(dir, { recursive: true });
      try {
        return VaultIndex.openFile(vault, file);
      } catch (cause) {
        if (!DAMAGED.has((cause as { code?: string }).code ?? "")) throw cause;
        removeIndexFiles(file);
        return VaultIndex.openFile(vault, file);
      }
    } catch (cause) {
      if (cause instanceof NgzError) throw cause;
      throw new NgzError("INDEX_FAILED", `could not open the index in ${dir}`, { cause });
    }
  }

  private static openFile(vault: string, file: string): VaultIndex {
    let db = new Database(file);
    try {
      let version = db.pragma("user_version", { simple: true });
      if (version !== INDEX_SCHEMA_VERSION && version !== 0) {
        db.close();
        removeIndexFiles(file);
        db = new Database(file);
        version = 0;
      }
      db.pragma("journal_mode = WAL");
      if (version === 0) {
        db.exec(SCHEMA);
        db.pragma(`user_version = ${INDEX_SCHEMA_VERSION}`);
      }
      return new VaultIndex(vault, db, version === 0);
    } catch (cause) {
      db.close();
      throw cause;
    }
  }

  /** Reads the whole vault and replaces everything in the index with it. */
  reindex(): Promise<ReindexCounts> {
    return this.oneAtATime(async () => {
      const paths = [
        ...(await listMarkdown(this.vault, "projects")),
        ...(await listMarkdown(this.vault, "entries")),
      ];
      const stamps = await stampAll(this.vault, [...paths, ...VAULT_YAML]);
      const files = await this.readFiles(paths);
      const yaml = await this.readVaultYaml();
      this.write(() => {
        for (const table of ["entries", "projects", "problems", "search", "files"]) {
          this.db.prepare(`DELETE FROM ${table}`).run();
        }
        this.putAll(files, yaml);
        this.putStamps(stamps);
      });
      return this.counts();
    });
  }

  /**
   * Brings the index up to date after files changed, were added or were removed. Each path
   * (from the vault root, either separator) may be a file or a folder: whatever the index
   * held at or under it is replaced by what is on disk now. Paths NGZ does not index, such
   * as `.trash/…`, change nothing; a YAML file at the vault root rereads it. The result is
   * the same as a full reindex. Throws `VAULT_PATH_OUTSIDE` for a path outside the vault.
   */
  update(paths: readonly string[]): Promise<void> {
    return this.oneAtATime(async () => {
      const rels = [...new Set(paths.map((p) => resolveInVault(this.vault, p).rel))];
      const present = new Set<string>();
      for (const rel of rels) {
        for (const path of await listMarkdown(this.vault, rel)) present.add(path);
      }
      const sorted = [...present].sort(compare);
      const stamps = await stampAll(this.vault, [...sorted, ...VAULT_YAML]);
      const files = await this.readFiles(sorted);
      const yaml = await this.readVaultYaml();
      this.write(() => {
        for (const rel of rels) this.removeUnder(rel);
        this.putAll(files, yaml);
        this.putStamps(stamps);
      });
    });
  }

  /**
   * Finds the entry, project and vault YAML files added, changed or removed since the index
   * last read them, by modified time and size, and re-reads only those. Many changes, or an
   * index never filled, mean a full reindex. Call it before reading the index when files may
   * have changed outside NGZ. An edit that keeps both the size and the modified time (within
   * the file system's clock step) is not seen; reindex() always is.
   */
  async refresh(): Promise<RefreshResult> {
    const known = new Map(
      this.db
        .prepare<[], { path: string; mtime_ms: number; size: number }>(
          "SELECT path, mtime_ms, size FROM files",
        )
        .all()
        .map((row) => [row.path, row] as const),
    );
    if (known.size === 0) {
      const counts = await this.reindex();
      return { changed: counts.entries + counts.projects + counts.unparsed, rebuilt: true };
    }
    const paths = [
      ...(await listMarkdown(this.vault, "projects")),
      ...(await listMarkdown(this.vault, "entries")),
      ...VAULT_YAML,
    ];
    const changed = new Set<string>();
    for (const now of await stampAll(this.vault, paths)) {
      const then = known.get(now.path);
      known.delete(now.path);
      if (then === undefined || then.mtime_ms !== now.mtimeMs || then.size !== now.size) {
        changed.add(now.path);
      }
    }
    for (const gone of known.keys()) changed.add(gone);
    if (changed.size === 0) return { changed: 0, rebuilt: false };
    if (changed.size > REBUILD_OVER) {
      await this.reindex();
      return { changed: changed.size, rebuilt: true };
    }
    await this.update([...changed]);
    return { changed: changed.size, rebuilt: false };
  }

  /**
   * Files whose text matches every word of `query` at the start of a word, best match
   * first. Arabic is folded as in ADR-0008. Empty when the query has no words.
   */
  search(query: string, limit = 50): SearchHit[] {
    const match = ftsQuery(query);
    if (match === null) return [];
    return this.db
      .prepare<[string, number], SearchHit>(
        "SELECT path, kind FROM search WHERE search MATCH ? ORDER BY bm25(search), path LIMIT ?",
      )
      .all(match, limit);
  }

  /**
   * Entries matching `query` as search() does, newest first by when they happened
   * (ADR-0028 §1), at most `limit`. `total` counts every matching entry; `unreadable`, the
   * entry files that match but could not be parsed.
   */
  searchEntries(query: string, limit = 1000): EntrySearch {
    const match = ftsQuery(query);
    if (match === null) return { entries: [], total: 0, unreadable: 0 };
    const counts = this.db
      .prepare<[string], { entries: number; unreadable: number }>(
        `SELECT count(*) FILTER (WHERE kind = 'entry') AS entries,
                count(*) FILTER (WHERE kind = 'unparsed' AND path LIKE 'entries/%') AS unreadable
         FROM search WHERE search MATCH ?`,
      )
      .get(match);
    return {
      entries: querySearchEntries(this.db, match, limit),
      total: counts?.entries ?? 0,
      unreadable: counts?.unreadable ?? 0,
    };
  }

  /** The vault's Problems as of the last change, by path then code, as the scan gives them. */
  problems(): Problem[] {
    return this.db
      .prepare<[], { path: string; code: string; message: string }>(
        "SELECT path, code, message FROM problems ORDER BY rowid",
      )
      .all()
      .map((row) => ({ ...row, code: ProblemCode.parse(row.code) }))
      .sort((a, b) => compare(a.path, b.path) || compare(a.code, b.code));
  }

  /** Every entry, or one project's, newest first. */
  entries(query: EntriesQuery = {}): EntrySummary[] {
    return queryEntries(this.db, query);
  }

  /** Open loops, oldest first (docs/VAULT_FORMAT.md §7, ADR-0009). */
  openLoops(query: OpenLoopsQuery = {}): EntrySummary[] {
    return queryOpenLoops(this.db, query);
  }

  /** Every project file, by path, with its status from its latest `status` entry. */
  projectStates(): ProjectState[] {
    return queryProjectStates(this.db);
  }

  /** When each project's newest entry was logged, by slug. */
  lastLogged(): Map<string, string> {
    return queryLastLogged(this.db);
  }

  /** Entries with no project, newest first. */
  inbox(): EntrySummary[] {
    return queryInbox(this.db);
  }

  /** Entries logged or happened in the span, newest logged first. */
  dayEntries(query: DayQuery): EntrySummary[] {
    return queryDayEntries(this.db, query);
  }

  /** The entry with the latest `created`, or undefined when there is none. */
  newestEntry(): EntrySummary | undefined {
    return queryNewestEntry(this.db);
  }

  close(): void {
    this.db.close();
  }

  private oneAtATime<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async readFiles(paths: readonly string[]): Promise<ReadFile[]> {
    return mapLimit(paths, async (path): Promise<ReadFile> => {
      if (markdownKind(path) === "project") {
        const result = await readProject(this.vault, path);
        return result.ok ? { kind: "project", file: result.file } : this.unparsed(result.problem);
      }
      const result = await readEntry(this.vault, path);
      return result.ok ? { kind: "entry", file: result.file } : this.unparsed(result.problem);
    });
  }

  /** A file NGZ can't parse is still searchable as text (VAULT_FORMAT.md §10). */
  private async unparsed(problem: Problem): Promise<ReadFile> {
    if (problem.code === "FILE_MISSING") return { kind: "problem", problem, text: null };
    const read = await readText(resolveInVault(this.vault, problem.path).abs, problem.path);
    return { kind: "problem", problem, text: read?.text ?? null };
  }

  private async readVaultYaml(): Promise<VaultYaml> {
    const problems: Problem[] = [];
    const keep = <F>(result: ReadResult<F>): F | null => {
      if (result.ok) return result.file;
      problems.push(result.problem);
      return null;
    };
    keep(await readVaultConfig(this.vault));
    const types = keep(await readTypes(this.vault));
    const people = keep(await readPeople(this.vault));
    return { types: types?.data ?? null, people: people?.data ?? null, problems };
  }

  private write(fn: () => void): void {
    try {
      this.db.transaction(fn)();
    } catch (cause) {
      throw new NgzError("INDEX_FAILED", "could not write the index", { cause });
    }
  }

  /** Deletes the rows for `rel` and for everything under it, if it is a folder. */
  private removeUnder(rel: string): void {
    // Paths under "a/b" sort between "a/b/" and "a/b0": "0" is the character after "/".
    const from = `${rel}/`;
    const to = `${rel}0`;
    const where = "path = ? OR (path >= ? AND path < ?)";
    for (const table of ["entries", "projects", "search", "files"]) {
      this.db.prepare(`DELETE FROM ${table} WHERE ${where}`).run(rel, from, to);
    }
    this.db.prepare(`DELETE FROM problems WHERE across = 0 AND (${where})`).run(rel, from, to);
  }

  /** Writes the files read, the YAML files' Problems, and the checks across files. */
  private putAll(files: readonly ReadFile[], yaml: VaultYaml): void {
    for (const read of files) {
      if (read.kind === "entry") this.putEntry(read.file);
      else if (read.kind === "project") this.putProject(read.file);
      else {
        this.putProblem(read.problem, false);
        if (read.text !== null) this.putSearch(read.problem.path, "unparsed", read.text);
      }
    }

    const marks = VAULT_YAML.map(() => "?").join(", ");
    this.db.prepare(`DELETE FROM problems WHERE path IN (${marks})`).run(...VAULT_YAML);
    for (const problem of yaml.problems) this.putProblem(problem, false);

    this.db.prepare("DELETE FROM loop_types").run();
    for (const type of yaml.types ?? DEFAULT_TYPES) {
      if (type.loop) this.insert.loopType.run(type.key);
    }

    this.db.prepare("DELETE FROM problems WHERE across = 1").run();
    for (const problem of checkAcrossFiles(
      yaml.types,
      yaml.people,
      this.checkedProjects(),
      this.checkedEntries(),
    )) {
      this.putProblem(problem, true);
    }
  }

  private checkedEntries(): CheckedEntry[] {
    type Row = {
      path: string;
      id: string;
      type: string;
      project: string | null;
      people: string;
      owner: string | null;
      due: string | null;
    };
    return this.db
      .prepare<[], Row>("SELECT path, id, type, project, people, owner, due FROM entries")
      .all()
      .sort((a, b) => compare(a.path, b.path))
      .map((row) => {
        const people = StringList.parse(JSON.parse(row.people));
        return {
          path: row.path,
          data: {
            id: row.id,
            type: row.type,
            ...(row.project === null ? {} : { project: row.project }),
            ...(people.length === 0 ? {} : { people }),
            ...(row.owner === null ? {} : { owner: row.owner }),
            ...(row.due === null ? {} : { due: row.due }),
          },
        };
      });
  }

  private checkedProjects(): CheckedProject[] {
    return this.db
      .prepare<[], { path: string; slug: string; owner: string | null }>(
        "SELECT path, slug, owner FROM projects",
      )
      .all()
      .sort((a, b) => compare(a.path, b.path))
      .map((row) => ({
        path: row.path,
        data: { slug: row.slug, ...(row.owner === null ? {} : { owner: row.owner }) },
      }));
  }

  private counts(): ReindexCounts {
    const count = (sql: string) => this.db.prepare<[], { n: number }>(sql).get()?.n ?? 0;
    return {
      entries: count("SELECT count(*) AS n FROM entries"),
      projects: count("SELECT count(*) AS n FROM projects"),
      unparsed: count("SELECT count(*) AS n FROM search WHERE kind = 'unparsed'"),
      problems: count("SELECT count(*) AS n FROM problems"),
    };
  }

  /** Replaces the stamps of the files just read, and of the vault YAML files. */
  private putStamps(stamps: readonly Stamp[]): void {
    const marks = VAULT_YAML.map(() => "?").join(", ");
    this.db.prepare(`DELETE FROM files WHERE path IN (${marks})`).run(...VAULT_YAML);
    for (const s of stamps) this.insert.file.run(s.path, s.mtimeMs, s.size);
  }

  private putProblem(problem: Problem, across: boolean): void {
    this.insert.problem.run(problem.path, problem.code, problem.message, across ? 1 : 0);
  }

  private putEntry({ path, data, body, hash }: MarkdownFile<EntryFrontmatter>): void {
    this.insert.entry.run({
      path,
      id: data.id,
      type: data.type,
      project: data.project ?? null,
      occurred: data.occurred,
      occurredMs: Date.parse(data.occurred),
      created: data.created,
      createdMs: Date.parse(data.created),
      edited: data.edited ?? null,
      people: JSON.stringify(data.people ?? []),
      owner: data.owner ?? null,
      due: data.due ?? null,
      resolves: data.resolves ?? null,
      meeting: data.meeting ?? null,
      status: data.status ?? null,
      tags: JSON.stringify(data.tags ?? []),
      source: data.source,
      body,
      hash,
    });
    this.putSearch(path, "entry", [body, ...(data.tags ?? [])].join("\n"));
  }

  private putProject({ path, data, body, hash }: MarkdownFile<ProjectFrontmatter>): void {
    this.insert.project.run(
      path,
      data.slug,
      data.name,
      JSON.stringify(data.aliases ?? []),
      data.owner ?? null,
      data.archived === true ? 1 : 0,
      body,
      hash,
    );
    this.putSearch(
      path,
      "project",
      [data.slug, data.name, ...(data.aliases ?? []), body].join("\n"),
    );
  }

  private putSearch(path: string, kind: SearchKind, text: string): void {
    this.insert.search.run(path, kind, indexText(text));
  }
}

/**
 * The modified time and size of each path that is a file, taken before the file is read, so
 * a change made while it is read shows as a change at the next refresh().
 */
async function stampAll(vault: string, paths: readonly string[]): Promise<Stamp[]> {
  const stamps = await mapLimit(paths, async (path): Promise<Stamp | null> => {
    try {
      const s = await stat(resolveInVault(vault, path).abs);
      return s.isFile() ? { path, mtimeMs: s.mtimeMs, size: s.size } : null;
    } catch (cause) {
      const code = (cause as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ENOTDIR") return null;
      throw new NgzError("VAULT_READ_FAILED", `could not look at ${path}`, { cause });
    }
  });
  return stamps.filter((s) => s !== null);
}

/** Deletes the index and SQLite's side files. Only ever called on .ngz/index.sqlite. */
function removeIndexFiles(file: string): void {
  for (const suffix of ["", "-wal", "-shm"]) rmSync(`${file}${suffix}`, { force: true });
}
