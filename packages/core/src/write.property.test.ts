// Property tests (fast-check): whatever valid entry NGZ writes, it reads back unchanged,
// and an edit keeps every key it was not asked to change, in the same order.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ENTRY_KEY_ORDER, type EntryFrontmatter } from "@ngz/contracts";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseDocument } from "yaml";
import { splitFrontmatter } from "./frontmatter.js";
import { readEntry } from "./read.js";
import { createEntry, type FieldChanges, updateEntry } from "./write.js";

const kebab = fc
  .stringMatching(/^[a-z0-9]{1,8}(-[a-z0-9]{1,8}){0,2}$/)
  .filter((s) => s.length <= 40);
const two = (n: number) => String(n).padStart(2, "0");

const timestamp = fc
  .record({
    y: fc.integer({ min: 1990, max: 2099 }),
    mo: fc.integer({ min: 1, max: 12 }),
    d: fc.integer({ min: 1, max: 28 }),
    h: fc.integer({ min: 0, max: 23 }),
    mi: fc.integer({ min: 0, max: 59 }),
    s: fc.integer({ min: 0, max: 59 }),
    off: fc.constantFrom("Z", "+03:00", "-08:00", "+05:30", "+00:00"),
  })
  .map((t) => `${t.y}-${two(t.mo)}-${two(t.d)}T${two(t.h)}:${two(t.mi)}:${two(t.s)}${t.off}`);

const date = timestamp.map((t) => t.slice(0, 10));

/** Text in any script, including Arabic and YAML-significant characters. */
const text = fc.oneof(
  fc.string({ unit: "grapheme" }),
  fc.constantFrom(
    "سارة",
    "يوم الأحد",
    "a: b",
    "# not a comment",
    "---",
    "- item",
    "'q'",
    '"',
    "null",
  ),
);

/** Text NGZ can keep exactly: CRLF and a leading BOM are normalised by design (§2). */
const body = fc
  .array(text, { maxLength: 4 })
  .map((parts) => parts.join("\n"))
  .filter((s) => !s.includes("\r") && !s.startsWith("﻿"));

const known = new Set<string>(ENTRY_KEY_ORDER);
const unknownKeys = fc.dictionary(
  fc.stringMatching(/^x_[a-z0-9_]{1,8}$/).filter((k) => !known.has(k)),
  fc.oneof(
    text.filter((s) => s !== "" && !s.includes("\r")),
    fc.integer(),
    fc.boolean(),
    fc.array(kebab, { minLength: 1 }),
  ),
  { maxKeys: 4 },
);

const entry: fc.Arbitrary<EntryFrontmatter> = fc
  .record(
    {
      id: fc.ulid(),
      type: fc
        .stringMatching(/^[a-z][a-z0-9-]{0,12}$/)
        .filter((t) => t !== "status" && t !== "resolution"),
      project: kebab,
      occurred: timestamp,
      created: timestamp,
      edited: timestamp,
      people: fc.array(kebab, { minLength: 1, maxLength: 3 }),
      owner: kebab,
      due: date,
      tags: fc.array(kebab, { minLength: 1, maxLength: 3 }),
      source: fc.constantFrom("typed", "quick", "mom", "cli", "import" as const),
      parse: fc.record(
        {
          by: fc.constantFrom("tokens", "rules", "llm", "user" as const),
          model: fc.stringMatching(/^[a-z0-9.-]{1,20}$/),
          confidence: fc.double({ min: 0, max: 1, noNaN: true }),
          reviewed: fc.boolean(),
        },
        { requiredKeys: ["by", "reviewed"] },
      ),
    },
    { requiredKeys: ["id", "type", "occurred", "created", "source"] },
  )
  .chain((e) => unknownKeys.map((extra) => ({ v: 1 as const, ...e, ...extra })));

/** Changes to optional known keys: a new value, or null to remove the key. */
const changes: fc.Arbitrary<FieldChanges<EntryFrontmatter>> = fc.record(
  {
    project: fc.option(kebab),
    edited: fc.option(timestamp),
    people: fc.option(fc.array(kebab, { minLength: 1, maxLength: 3 })),
    owner: fc.option(kebab),
    due: fc.option(date),
    tags: fc.option(fc.array(kebab, { minLength: 1, maxLength: 3 })),
  },
  { requiredKeys: [] },
);

async function withVault<T>(run: (vault: string) => Promise<T>): Promise<T> {
  const vault = await mkdtemp(join(tmpdir(), "ngz-prop-"));
  try {
    return await run(vault);
  } finally {
    await rm(vault, { recursive: true, force: true });
  }
}

async function keysOnDisk(vault: string, rel: string): Promise<string[]> {
  const split = splitFrontmatter(await readFile(join(vault, rel), "utf8"));
  return Object.keys(parseDocument(split?.yaml ?? "").toJS() as object);
}

// 150 runs that each create a temp vault: well over 5 s on a slow disk or under virus scanning.
const PROPERTY_TIMEOUT_MS = 60_000;

describe("write → read", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  it("is the identity for any valid entry and body", async () => {
    await fc.assert(
      fc.asyncProperty(entry, body, (data, text) =>
        withVault(async (vault) => {
          const saved = await createEntry(vault, data, text);
          const back = await readEntry(vault, saved.path);
          expect(back.ok ? undefined : back.problem).toBeUndefined();
          if (!back.ok) return;
          expect(back.file.data).toEqual(data);
          expect(back.file.body).toBe(text);
          expect(back.file.hash).toBe(saved.hash);
        }),
      ),
      { numRuns: 150 },
    );
  });

  it("an edit keeps untouched keys and their order, and appends new keys in table order", async () => {
    await fc.assert(
      fc.asyncProperty(entry, changes, body, (data, set, text) =>
        withVault(async (vault) => {
          const saved = await createEntry(vault, data, "before");
          const keysBefore = await keysOnDisk(vault, saved.path);
          const edited = await updateEntry(vault, saved, { set, body: text });

          const back = await readEntry(vault, saved.path);
          if (!back.ok) throw new Error(back.problem.message);
          expect(back.file).toEqual(edited);

          const expected: Record<string, unknown> = { ...data };
          for (const [key, value] of Object.entries(set)) {
            if (value === null) delete expected[key];
            else expected[key] = value;
          }
          expect(back.file.data).toEqual(expected);
          expect(back.file.body).toBe(text);

          const removed = new Set(
            Object.keys(set).filter((k) => set[k as keyof typeof set] === null),
          );
          const kept = keysBefore.filter((k) => !removed.has(k));
          const added = ENTRY_KEY_ORDER.filter(
            (k) => !keysBefore.includes(k) && set[k as keyof typeof set] != null,
          );
          expect(await keysOnDisk(vault, saved.path)).toEqual([...kept, ...added]);
        }),
      ),
      { numRuns: 150 },
    );
  });
});
