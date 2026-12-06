// Derived state (docs/VAULT_FORMAT.md §7), read from the index: open loops, each project's
// status and the Inbox. Nothing here is stored in vault files. Flagged entries (an unknown
// project, two files with one id) count like any other (ADR-0007).
import { type EntrySummary, type ProjectState, ProjectStatus } from "@ngz/contracts";
import type Database from "better-sqlite3";
import { z } from "zod";
import { compare } from "./vault-files.js";

/** The columns an EntrySummary is built from. */
const SUMMARY_COLUMNS =
  "e.path, e.id, e.type, e.project, e.occurred, e.created, e.people, e.owner, e.due, e.tags, e.body";

interface SummaryRow {
  path: string;
  id: string;
  type: string;
  project: string | null;
  occurred: string;
  created: string;
  people: string;
  owner: string | null;
  due: string | null;
  tags: string;
  body: string;
}

const StringList = z.array(z.string());

function toSummary(row: SummaryRow): EntrySummary {
  return {
    path: row.path,
    id: row.id,
    type: row.type,
    ...(row.project === null ? {} : { project: row.project }),
    occurred: row.occurred,
    created: row.created,
    people: StringList.parse(JSON.parse(row.people)),
    ...(row.owner === null ? {} : { owner: row.owner }),
    ...(row.due === null ? {} : { due: row.due }),
    tags: StringList.parse(JSON.parse(row.tags)),
    body: row.body,
  };
}

export interface OpenLoopsQuery {
  /** Only this project's loops. Omit for every project and the Inbox. */
  project?: string;
}

/**
 * Entries of a `loop: true` type that no other entry names in `resolves`, oldest first.
 * Which types are loops comes from types.yaml, or from the built-in list while types.yaml
 * is unusable (ADR-0009). A `resolves` closes every file with that id, so two copies of
 * one entry close together.
 */
export function queryOpenLoops(db: Database.Database, query: OpenLoopsQuery = {}): EntrySummary[] {
  const byProject = query.project === undefined ? "" : "AND e.project = @project";
  return db
    .prepare<{ project?: string }, SummaryRow>(
      `SELECT ${SUMMARY_COLUMNS} FROM entries e
       JOIN loop_types t ON t.key = e.type
       WHERE NOT EXISTS (SELECT 1 FROM entries r WHERE r.resolves = e.id)
       ${byProject}
       ORDER BY e.occurred_ms, e.path`,
    )
    .all(query.project === undefined ? {} : { project: query.project })
    .map(toSummary);
}

export interface EntriesQuery {
  /** Only this project's entries. Omit for every entry, the Inbox included. */
  project?: string;
}

/** Every entry, or one project's, newest first; ties by path, as the Inbox. */
export function queryEntries(db: Database.Database, query: EntriesQuery = {}): EntrySummary[] {
  const byProject = query.project === undefined ? "" : "WHERE e.project = @project";
  return db
    .prepare<{ project?: string }, SummaryRow>(
      `SELECT ${SUMMARY_COLUMNS} FROM entries e
       ${byProject}
       ORDER BY e.occurred_ms DESC, e.path`,
    )
    .all(query.project === undefined ? {} : { project: query.project })
    .map(toSummary);
}

/**
 * The entries whose text matches an FTS5 query (ftsQuery), newest first by when they
 * happened, ties by path, as the timeline: at most `limit` of them.
 */
export function querySearchEntries(
  db: Database.Database,
  match: string,
  limit: number,
): EntrySummary[] {
  return db
    .prepare<[string, number], SummaryRow>(
      `SELECT ${SUMMARY_COLUMNS} FROM entries e
       WHERE e.path IN (SELECT path FROM search WHERE search MATCH ? AND kind = 'entry')
       ORDER BY e.occurred_ms DESC, e.path
       LIMIT ?`,
    )
    .all(match, limit)
    .map(toSummary);
}

/** A span of time in ms since the epoch: from `start`, up to but not including `end`. */
export interface DayQuery {
  start: number;
  end: number;
}

/**
 * Entries logged or happened in the span (ADR-0023 addendum), newest logged first; ties by
 * the later id, then path. The capture screen asks for today's.
 */
export function queryDayEntries(db: Database.Database, query: DayQuery): EntrySummary[] {
  return db
    .prepare<DayQuery, SummaryRow>(
      `SELECT ${SUMMARY_COLUMNS} FROM entries e
       WHERE (e.created_ms >= @start AND e.created_ms < @end)
          OR (e.occurred_ms >= @start AND e.occurred_ms < @end)
       ORDER BY e.created_ms DESC, e.id DESC, e.path`,
    )
    .all({ start: query.start, end: query.end })
    .map(toSummary);
}

/**
 * The entry with the latest `created`, wherever it came from (ADR-0023 §4); ties go to the
 * later id, then the path. Undefined in a vault with no entries.
 */
export function queryNewestEntry(db: Database.Database): EntrySummary | undefined {
  const row = db
    .prepare<[], SummaryRow>(
      `SELECT ${SUMMARY_COLUMNS} FROM entries e
       ORDER BY e.created_ms DESC, e.id DESC, e.path LIMIT 1`,
    )
    .get();
  return row === undefined ? undefined : toSummary(row);
}

/**
 * When each project's newest entry was logged (`created`), by slug; for the `g p` picker's
 * order (ADR-0025 §1). A project with no entries is not in the map.
 */
export function queryLastLogged(db: Database.Database): Map<string, string> {
  // SQLite takes the other columns of a MAX() aggregate from the row that has the maximum.
  const rows = db
    .prepare<[], { project: string; created: string }>(
      `SELECT e.project, e.created, MAX(e.created_ms) FROM entries e
       WHERE e.project IS NOT NULL GROUP BY e.project`,
    )
    .all();
  return new Map(rows.map((r) => [r.project, r.created]));
}

/** Entries with no `project`, newest first. */
export function queryInbox(db: Database.Database): EntrySummary[] {
  return db
    .prepare<[], SummaryRow>(
      `SELECT ${SUMMARY_COLUMNS} FROM entries e
       WHERE e.project IS NULL
       ORDER BY e.occurred_ms DESC, e.path`,
    )
    .all()
    .map(toSummary);
}

/**
 * Every project file, by path, with the `status` of its latest `status` entry by
 * `occurred`; `unset` when it has none. Ties go to the later `created`, then the larger id
 * (later ULID), then the path, so the answer never depends on read order.
 */
export function queryProjectStates(db: Database.Database): ProjectState[] {
  type StatusRow = SummaryRow & { status: string; occurred_ms: number };
  const latest = new Map<string, { entry: EntrySummary; status: ProjectStatus; key: SortKey }>();
  const rows = db
    .prepare<[], StatusRow>(
      `SELECT ${SUMMARY_COLUMNS}, e.status, e.occurred_ms FROM entries e
       WHERE e.type = 'status' AND e.status IS NOT NULL AND e.project IS NOT NULL`,
    )
    .all();
  for (const row of rows) {
    const project = row.project as string;
    const key: SortKey = [row.occurred_ms, Date.parse(row.created), row.id, row.path];
    const current = latest.get(project);
    if (current === undefined || later(key, current.key)) {
      latest.set(project, { entry: toSummary(row), status: ProjectStatus.parse(row.status), key });
    }
  }

  return db
    .prepare<[], { path: string; slug: string; name: string; archived: number }>(
      "SELECT path, slug, name, archived FROM projects",
    )
    .all()
    .sort((a, b) => compare(a.path, b.path))
    .map((row) => {
      const found = latest.get(row.slug);
      return {
        path: row.path,
        slug: row.slug,
        name: row.name,
        archived: row.archived === 1,
        status: found?.status ?? "unset",
        ...(found === undefined ? {} : { statusEntry: found.entry }),
      };
    });
}

/** occurred (ms), created (ms), id, path. */
type SortKey = [number, number, string, string];

function later(a: SortKey, b: SortKey): boolean {
  if (a[0] !== b[0]) return a[0] > b[0];
  if (a[1] !== b[1]) return a[1] > b[1];
  return (compare(a[2], b[2]) || compare(a[3], b[3])) > 0;
}
