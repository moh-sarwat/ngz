import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { captureEntry, loadCaptureVault } from "./capture.js";

// SPEC: Enter until the file is on disk ≤ 50 ms. This times the save as the app runs it:
// the vault read once, then each line parsed, saved and people.yaml checked. The index is
// updated after the save and is not part of it.
const LIMIT_MS = 50;
const example = join(import.meta.dirname, "../../../examples/vault");
let vault: string;

beforeAll(async () => {
  vault = await mkdtemp(join(tmpdir(), "ngz-capture-perf-"));
  await cp(example, vault, { recursive: true });
});

afterAll(async () => {
  await rm(vault, { recursive: true, force: true });
});

it(`saves a typed line to disk in under ${LIMIT_MS} ms`, async () => {
  const context = await loadCaptureVault(vault);
  const line = (i: number) =>
    `#atlas !a send the signed contract ${i} to @sara due:next friday +legal ثم المتابعة غداً`;
  // Each save gets its own millisecond: the file name holds the id's time part, so two saves
  // in one millisecond (easy on a fast machine) would name the same file.
  const base = Date.now();
  let n = 0;
  const save = (i: number) =>
    captureEntry(context, line(i), { source: "typed", now: new Date(base + n++) });
  for (let i = 0; i < 10; i++) await save(i);
  const runs: number[] = [];
  for (let i = 0; i < 100; i++) {
    const start = performance.now();
    await save(i);
    runs.push(performance.now() - start);
  }
  runs.sort((a, b) => a - b);
  const p95 = runs[Math.floor(runs.length * 0.95)] ?? Number.POSITIVE_INFINITY;
  const median = runs[Math.floor(runs.length / 2)] ?? Number.POSITIVE_INFINITY;
  console.log(`capture to disk: median ${median.toFixed(2)} ms, p95 ${p95.toFixed(2)} ms`);
  expect(p95).toBeLessThan(LIMIT_MS);
});
