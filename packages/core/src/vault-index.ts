// The search index, .ngz/index.sqlite (docs/VAULT_FORMAT.md §9, ADR-0008). It is derived
// from the vault and disposable: when its schema is out of date or the file is damaged, it
// is thrown away and rebuilt. Rows are keyed by file path, not by id, because two files can
// share an id until the user fixes it (ADR-0007).
import { mkdirSync, rmSync } from "node:fs";
import {
  type EntryFrontmatter,
  isUnusableFile,
  NgzError,
  type Problem,
  ProblemCode,
  type ProjectFrontmatter,
} from "@ngz/contracts";
import Database from "better-sqlite3";
import { readText } from "./file-io.js";
import type { MarkdownFile } from "./read.js";
import { scanVault } from "./scan.js";
import { ftsQuery, indexText } from "./search-text.js";
import { resolveInVault } from "./vault-path.js";

/** Bump when the schema changes: an index with another version is rebuilt from the vault. */
export const INDEX_SCHEMA_VERSION = 1;

const SCHEMA = `
CREATE TABLE entries (
  path TEXT PRIMARY KEY,
  id TEXT NOT NULL,
  type TEXT NOT NULL,
  project TEXT,
  occurred TEXT NOT NULL,
  occurred_ms INTEGER NOT NULL,
  created TEXT NOT NULL,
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
CREATE TABLE problems (
  path TEXT NOT NULL,
  code TEXT NOT NULL,
  message TEXT NOT NULL
) STRICT;
CREATE INDEX problems_path ON problems (path);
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

export interface ReindexCounts {
  entries: number;
  projects: number;
  /** Entry and project files that do not parse; their text is still searchable. */
  unparsed: number;
  problems: number;
}

/** SQLite result codes meaning the file is not a usable database. */
const DAMAGED = new Set(["SQLITE_NOTADB", "SQLITE_CORRUPT"]);

/** An entry or project file that does not parse, but whose text can still be searched. */
function isUnparsedMarkdown(problem: Problem): boolean {
  return (
    isUnusableFile(problem) &&
    problem.code !== "FILE_MISSING" &&
    /^(entries\/.+|projects\/[^/]+)\.md$/.test(problem.path)
  );
}

export class VaultIndex {
  /**
   * True when the index was just created empty (first run, a schema change, or a damaged
   * file): call reindex() before searching.
   */
  readonly fresh: boolean;

  private readonly insert: Record<"entry" | "project" | "problem" | "search", Database.Statement>;

  private constructor(
    private readonly vault: string,
    private readonly db: Database.Database,
    fresh: boolean,
  ) {
    this.fresh = fresh;
    this.insert = {
      entry: db.prepare(
        `INSERT INTO entries VALUES (
          @path, @id, @type, @project, @occurred, @occurredMs, @created, @edited, @people,
          @owner, @due, @resolves, @meeting, @status, @tags, @source, @body, @hash)`,
      ),
      project: db.prepare("INSERT INTO projects VALUES (?, ?, ?, ?, ?, ?, ?, ?)"),
      problem: db.prepare("INSERT INTO problems VALUES (?, ?, ?)"),
      search: db.prepare("INSERT INTO search VALUES (?, ?, ?)"),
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
  async reindex(): Promise<ReindexCounts> {
    const scan = await scanVault(this.vault);
    const unparsed: { path: string; text: string }[] = [];
    for (const problem of scan.problems) {
      if (!isUnparsedMarkdown(problem)) continue;
      const read = await readText(resolveInVault(this.vault, problem.path).abs, problem.path);
      if (read !== null) unparsed.push({ path: problem.path, text: read.text });
    }

    this.write(() => {
      for (const table of ["entries", "projects", "problems", "search"]) {
        this.db.prepare(`DELETE FROM ${table}`).run();
      }
      for (const entry of scan.entries) this.putEntry(entry);
      for (const project of scan.projects) this.putProject(project);
      for (const file of unparsed) this.putSearch(file.path, "unparsed", file.text);
      for (const p of scan.problems) this.insert.problem.run(p.path, p.code, p.message);
    });
    return {
      entries: scan.entries.length,
      projects: scan.projects.length,
      unparsed: unparsed.length,
      problems: scan.problems.length,
    };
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

  /** The vault's Problems as of the last reindex, in the order the scan gave them. */
  problems(): Problem[] {
    return this.db
      .prepare<[], { path: string; code: string; message: string }>(
        "SELECT path, code, message FROM problems ORDER BY rowid",
      )
      .all()
      .map((row) => ({ ...row, code: ProblemCode.parse(row.code) }));
  }

  close(): void {
    this.db.close();
  }

  private write(fn: () => void): void {
    try {
      this.db.transaction(fn)();
    } catch (cause) {
      throw new NgzError("INDEX_FAILED", "could not write the index", { cause });
    }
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

/** Deletes the index and SQLite's side files. Only ever called on .ngz/index.sqlite. */
function removeIndexFiles(file: string): void {
  for (const suffix of ["", "-wal", "-shm"]) rmSync(`${file}${suffix}`, { force: true });
}
