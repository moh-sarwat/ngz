// Run with `pnpm perf`. The M0 gate: a full reindex of 10,000 entries takes at most 15 seconds (docs/ROADMAP.md).
// Entries are generated into a temp vault, in English and Arabic, spread over 24 months.
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it } from "vitest";
import { mapLimit } from "./vault-files.js";
import { VaultIndex } from "./vault-index.js";

const example = join(dirname(fileURLToPath(import.meta.url)), "../../../examples/vault");
const COUNT = 10_000;
const LIMIT_MS = 15_000;

const english = ["payment", "review", "vendor", "budget", "release", "design", "risk", "invoice"];
const arabic = ["الدفع", "مراجعة", "المورد", "الميزانية", "إطلاق", "التصميم", "مخاطر", "فاتورة"];
const types = ["note", "action", "decision", "blocker", "update"];

let root: string;
let vault: string;

/** A deterministic ULID-shaped id: 26 Crockford base-32 characters. */
function idFor(n: number): string {
  const digits = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  let out = "";
  for (let rest = n, i = 0; i < 10; i++, rest = Math.floor(rest / 32)) {
    out = digits[rest % 32] + out;
  }
  return `01JF${"0".repeat(12)}${out}`;
}

function entryFor(n: number): { path: string; text: string } {
  const month = String((n % 12) + 1).padStart(2, "0");
  const year = 2025 + (Math.floor(n / 12) % 2);
  const day = String((n % 28) + 1).padStart(2, "0");
  const hh = String(n % 24).padStart(2, "0");
  const mm = String(n % 60).padStart(2, "0");
  const type = types[n % types.length] as string;
  const id = idFor(n);
  const occurred = `${year}-${month}-${day}T${hh}:${mm}:00+03:00`;
  const words = n % 2 === 0 ? english : arabic;
  const body = Array.from({ length: 40 }, (_, i) => words[(n + i * 7) % words.length]).join(" ");
  return {
    path: `entries/${year}/${month}/${year}-${month}-${day}T${hh}${mm}_${type}_${id.slice(-10)}.md`,
    text: [
      "---",
      "v: 1",
      `id: ${id}`,
      `type: ${type}`,
      `project: ${n % 3 === 0 ? "atlas" : "harbor"}`,
      `occurred: ${occurred}`,
      `created: ${occurred}`,
      "source: typed",
      "tags: [perf]",
      "---",
      `Entry ${n}: ${body}.`,
      "",
    ].join("\n"),
  };
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "ngz-perf-"));
  vault = join(root, "vault");
  await cp(example, vault, { recursive: true });
  await rm(join(vault, "entries"), { recursive: true, force: true });
  const entries = Array.from({ length: COUNT }, (_, n) => entryFor(n));
  for (const dir of new Set(entries.map((e) => dirname(e.path)))) {
    await mkdir(join(vault, dir), { recursive: true });
  }
  await mapLimit(entries, (e) => writeFile(join(vault, e.path), e.text, "utf8"));
}, 120_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

it(`reindexes ${COUNT} entries in at most ${LIMIT_MS / 1000} s`, async () => {
  const index = VaultIndex.open(vault);
  try {
    const start = performance.now();
    const counts = await index.reindex();
    const ms = performance.now() - start;
    console.log(`reindex of ${COUNT} entries: ${Math.round(ms)} ms`);

    expect(counts).toEqual({ entries: COUNT, projects: 2, unparsed: 0, problems: 0 });
    expect(index.search("فاتورة").length).toBeGreaterThan(0);
    expect(ms).toBeLessThanOrEqual(LIMIT_MS);

    const one = entryFor(7);
    const startOne = performance.now();
    await index.update([one.path]);
    console.log(
      `update of 1 entry in a ${COUNT}-entry index: ${Math.round(performance.now() - startOne)} ms`,
    );

    // What `ngz ls` does first: look at every file for changes. Nothing changed here.
    const startRefresh = performance.now();
    expect(await index.refresh()).toEqual({ changed: 0, rebuilt: false });
    console.log(
      `refresh of a ${COUNT}-entry index, nothing changed: ${Math.round(performance.now() - startRefresh)} ms`,
    );

    // Derived state: no limit set yet; logged so the M0 gate review can see the numbers.
    const time = (label: string, fn: () => unknown[]) => {
      const startQuery = performance.now();
      const rows = fn().length;
      const ms = Math.round(performance.now() - startQuery);
      console.log(`${label}: ${rows} rows in ${ms} ms`);
    };
    time("open loops, all projects", () => index.openLoops());
    time("open loops, one project", () => index.openLoops({ project: "atlas" }));
    time("project states", () => index.projectStates());
    time("inbox", () => index.inbox());
    time("every entry, newest first", () => index.entries());

    // Search (ADR-0028): the spec's budget is 100 ms, at 50,000 entries; here a common
    // word in each language, which matches about one entry in eight.
    for (const word of ["vendor", "الميزانية"]) {
      const startSearch = performance.now();
      const found = index.searchEntries(word);
      const searchMs = Math.round(performance.now() - startSearch);
      console.log(
        `search "${word}": ${found.total} matches, ${found.entries.length} rows in ${searchMs} ms`,
      );
      expect(found.total).toBeGreaterThan(0);
      expect(searchMs).toBeLessThanOrEqual(100);
    }
  } finally {
    index.close();
  }
}, 60_000);
