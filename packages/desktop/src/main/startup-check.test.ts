import { describe, expect, it } from "vitest";
import { checkSqlite } from "./startup-check.js";

describe("checkSqlite", () => {
  it("opens SQLite with FTS5", () => {
    const report = checkSqlite();
    expect(report.fts5).toBe(true);
    expect(report.sqliteVersion).toMatch(/^3\.\d+\.\d+$/);
  });
});
