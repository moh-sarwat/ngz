// Checks at start-up that the native SQLite module loads in this process and has FTS5, which
// the index needs. Run inside Electron, it proves better-sqlite3 works with Electron's ABI.
import { NgzError } from "@ngz/contracts";
import Database from "better-sqlite3";

export interface StartupReport {
  readonly sqliteVersion: string;
  readonly fts5: true;
}

export function checkSqlite(): StartupReport {
  let db: Database.Database | undefined;
  try {
    db = new Database(":memory:");
    const row: unknown = db.prepare("SELECT sqlite_version() AS version").get();
    const version =
      typeof row === "object" && row !== null && "version" in row ? row.version : undefined;
    if (typeof version !== "string") throw new Error("sqlite_version() returned no version");
    db.exec("CREATE VIRTUAL TABLE fts_check USING fts5(text)");
    return { sqliteVersion: version, fts5: true };
  } catch (cause) {
    throw new NgzError("INDEX_FAILED", "SQLite (better-sqlite3 with FTS5) could not load", {
      cause,
    });
  } finally {
    db?.close();
  }
}
