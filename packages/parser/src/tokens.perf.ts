import { expect, it } from "vitest";
import { createTokenizer } from "./tokens.js";

// SPEC: tokens run on every keystroke and must take under 5 ms.
const LIMIT_MS = 5;

it(`tokenizes a long line against a large vault in under ${LIMIT_MS} ms`, () => {
  const projects = Array.from({ length: 500 }, (_, i) => ({
    slug: `project-${i}`,
    name: `Project ${i}`,
    aliases: [`alias ${i}`, `اسم ${i}`, `p${i}`],
  }));
  const people = Array.from({ length: 500 }, (_, i) => ({
    handle: `person-${i}`,
    aliases: [`شخص ${i}`],
  }));
  const tokenize = createTokenizer({ projects, people, types: [] });
  const line = Array.from(
    { length: 40 },
    (_, i) => `#project-${i} @person-${i} +tag${i} تحديث ^today due:thu word !note #unknown-${i}`,
  ).join(" "); // about 3,000 characters, far longer than a typed entry

  for (let i = 0; i < 20; i++) tokenize(line); // warm up
  const runs: number[] = [];
  for (let i = 0; i < 200; i++) {
    const start = performance.now();
    tokenize(line);
    runs.push(performance.now() - start);
  }
  runs.sort((a, b) => a - b);
  const p95 = runs[Math.floor(runs.length * 0.95)] ?? Number.POSITIVE_INFINITY;
  console.log(`tokenize ${line.length} chars: p95 ${p95.toFixed(3)} ms`);
  expect(p95).toBeLessThan(LIMIT_MS);
});

it(`reads a line full of dates in under ${LIMIT_MS} ms`, () => {
  const tokenize = createTokenizer({ projects: [], people: [], types: [] });
  const now = new Date(2026, 11, 3, 10, 0);
  // The slow path: phrases NGZ has no rule for go to chrono-node. 16 dates in one line, where
  // a typed entry has one or two.
  const line = Array.from(
    { length: 4 },
    (_, i) =>
      `^yesterday 3pm met ^someday soon maybe later due:next week ^${i + 1} days ago ok ^امس الساعة ٣ مساءً`,
  ).join(" ");

  for (let i = 0; i < 20; i++) tokenize(line, now);
  const runs: number[] = [];
  for (let i = 0; i < 200; i++) {
    const start = performance.now();
    tokenize(line, now);
    runs.push(performance.now() - start);
  }
  runs.sort((a, b) => a - b);
  const p95 = runs[Math.floor(runs.length * 0.95)] ?? Number.POSITIVE_INFINITY;
  console.log(`tokenize ${line.length} chars of dates: p95 ${p95.toFixed(3)} ms`);
  expect(p95).toBeLessThan(LIMIT_MS);
});
