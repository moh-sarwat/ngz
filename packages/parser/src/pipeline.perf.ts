import { expect, it } from "vitest";
import { createParser } from "./pipeline.js";

// SPEC: typed tokens and rules fill fields in under 20 ms.
const LIMIT_MS = 20;

it(`parses a long line against a large vault in under ${LIMIT_MS} ms`, () => {
  const projects = Array.from({ length: 500 }, (_, i) => ({
    slug: `project-${i}`,
    name: `Project number ${i}`,
    aliases: [`alias ${i}`, `اسم المشروع ${i}`, `codename${i}`],
  }));
  const people = Array.from({ length: 500 }, (_, i) => ({
    handle: `person-${i}`,
    aliases: [`شخص ${i}`],
  }));
  const types = Array.from({ length: 30 }, (_, i) => ({
    key: `type-${i}`,
    label: `Type ${i}`,
    label_ar: `نوع ${i}`,
    letter: String.fromCharCode(97 + (i % 26)),
    keywords: [`keyword${i}`, `two words ${i}`, `كلمة ${i}`],
    fields: ["owner", "due"] as ("owner" | "due")[],
  }));
  const parse = createParser({ projects, people, types });
  const now = new Date(2026, 11, 3, 10, 0);
  // About 3,000 characters, far longer than a typed entry: names, near misses, keywords,
  // past phrases and deadlines in both scripts, and words that start chrono-node reads.
  const line = Array.from(
    { length: 20 },
    (_, i) =>
      `codename${i} codenam${i}x keyword${i} a meeting last time 2 days ago by Friday ` +
      `@person-${i} أمس بحلول الخميس اسم المشروع ${i} متوقف word`,
  ).join(" ");

  for (let i = 0; i < 20; i++) parse(line, now); // warm up
  const runs: number[] = [];
  for (let i = 0; i < 100; i++) {
    const start = performance.now();
    parse(line, now);
    runs.push(performance.now() - start);
  }
  runs.sort((a, b) => a - b);
  const p95 = runs[Math.floor(runs.length * 0.95)] ?? Number.POSITIVE_INFINITY;
  console.log(`parse ${line.length} chars: p95 ${p95.toFixed(3)} ms`);
  expect(p95).toBeLessThan(LIMIT_MS);
});
