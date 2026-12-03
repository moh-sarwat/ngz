# NGZ roadmap

Six milestones, each closed by a gate Mohamed checks. Milestones are sequential. Each one
starts with a plan-mode session that breaks it into tasks below; M0 is broken down already.

| Milestone | Scope | Gate |
| --- | --- | --- |
| **M0 Foundations** | Monorepo, CI on 3 OSs, vault format v1, core, index, CLI | CLI adds entries with syntax; files round-trip; 10k reindex ≤ 15 s; CI green on all 3 |
| **M1 Desktop app, no AI** | Capture, projects, timeline, status card, shortcuts, palette, quick capture, en/ar UI | Mohamed uses it daily for a week without AI; Enter-to-disk ≤ 50 ms |
| **M2 Model bake-off** | Eval datasets, runner, runtime adapter, models.yaml, rules-only baseline | An ADR names the default model (or rules-only) with its eval report |
| **M3 AI in the app** | AI utility process, ghost chips, background fill, Review queue, corrections, status suggestions | Default model passes every eval gate inside the app |
| **M4 Meetings & briefs** | MoM mode, paste-and-split, briefs, Markdown/HTML/PDF export, present mode | A real week of meeting notes and a weekly brief, end to end |
| **M5 Public 0.1** | Installers, README/docs, contribution setup, first release | A newcomer installs and logs a first entry in ≤ 5 min from the README |

## M0 — Foundations (passed 2026-12-03)

- [x] **M0.1 Scaffold.** pnpm workspaces with the packages in CLAUDE.md (empty where not yet
      needed), TypeScript strict base config, Biome, Vitest, Changesets. GitHub Actions matrix
      (ubuntu, windows, macos): lint, typecheck, test. LICENSE (Apache-2.0 full text) + NOTICE,
      CONTRIBUTING (DCO sign-off), CODE_OF_CONDUCT (Contributor Covenant), SECURITY, .gitignore
      (incl. `.ngz/`, `eval/datasets/private/`). ADR-0001 updated with pinned versions.
- [x] **M0.2 Contracts.** zod schemas for Entry, Project, Person, TypeDef, VaultConfig exactly
      per `VAULT_FORMAT.md`, with tests using `examples/vault/`.
- [x] **M0.3 Vault read/write.** Read and write entries and projects; key-order and
      unknown-key preservation; CRLF/BOM tolerance; trash; Problems list. Property tests
      (fast-check): write → read is identity. Split into three PRs; saves follow ADR-0005.
  - [x] **M0.3a Read.** Frontmatter split (BOM/CRLF), readers for every vault file
        returning data or a Problem, `NgzError` and `Problem` in contracts.
  - [x] **M0.3b Write.** Create entries (file name rule), edit via the YAML document
        (key order, unknown keys), atomic save, refuse stale saves, property tests.
  - [x] **M0.3c Trash and Problems.** Move to `.trash/` without overwriting; vault scan
        with cross-file checks (ADR-0004) and duplicate ids.
- [x] **M0.4 Index.** better-sqlite3 schema; FTS5 with Arabic normalisation (alef forms,
      taa marbuta, alef maqsura, diacritics, tatweel) at index and query time; incremental
      update by file path; full reindex. Perf test: 10,000 generated entries ≤ 15 s.
      Split into two PRs; word matching follows ADR-0008.
  - [x] **M0.4a Index and search.** Arabic folding and article stripping, schema
        (entries, projects, Problems, FTS5), self-rebuild on schema change or damage,
        full reindex, search; unparsed files searchable as text.
  - [x] **M0.4b Incremental update and perf.** Update or remove one file by path;
        10,000-entry reindex ≤ 15 s; incremental = full rebuild.
- [x] **M0.5 Derived state.** Open loops, project status from `status` entries, Inbox.
      Read from the index; ADR-0009 covers a broken `types.yaml` and status ties.
- [x] **M0.6 Parser: tokens, rules, dates.** `#project` (slug or alias), `!x`/`!type`,
      `@handle`, `^when`, `due:`, `+tag`; English dates via chrono-node; Arabic day words and
      Eastern Arabic numerals; `date_order` from ngz.yaml. Table-driven tests, en + ar.
      Split into three PRs; tokens and dates follow ADR-0010, rules ADR-0012.
  - [x] **M0.6a Tokens.** `#project`, `!type`, `@person`, `+tag`, `^when`, `due:` with their
        places in the text; names folded as in search; unused tokens stay in the text.
  - [x] **M0.6b Dates.** chrono-node for English, NGZ rules for Arabic day words and
        Eastern Arabic numerals, `date_order` and `week_start`; `^` reads past, `due:` ahead.
  - [x] **M0.6c Rules and pipeline.** Alias matching (exact, then fuzzy), type keywords,
        dates in the sentence, merge (typed beats rules); timing ≤ 20 ms.
- [x] **M0.7 CLI.** `ngz init`, `ngz add "<text>"`, `ngz ls [--project] [--open]`,
      `ngz project add|rename`, `ngz reindex`, `ngz doctor` (prints Problems).
      Split into three PRs; the command follows ADR-0013, projects ADR-0015.
  - [x] **M0.7a Command, init, add, reindex.** Vite-bundled `ngz` (`pnpm ngz`), vault found
        by `--vault`, `$NGZ_VAULT` or walking up; `add` saves first, then new people and
        the index; a line with no type is a `note`.
  - [x] **M0.7b ls and doctor.** `ngz ls [--project] [--open]`, `ngz doctor` (prints Problems).
        `ls` re-reads files changed outside NGZ first; `doctor` exits 1 on Problems (ADR-0014).
  - [x] **M0.7c Projects.** `ngz project add`, `ngz project rename` (rewrites entries after a
        backup list in `.ngz/`). The old slug stays as an alias; an unparsable entry that may
        name the project stops the rename; running it again finishes one that stopped.
- [x] **M0 gate review** with Mohamed: demo with the commands, CI links, perf numbers.
      Passed 2026-12-03. 10k reindex 2.3–3.2 s in CI (limit 15 s); CI green on all 3 OSs.
  - [x] **Gate fix: `due:` on a type without one.** The demo saved `due` on an update,
        which `ngz doctor` then flagged. Now it stays in the text with a hint (ADR-0016).

## M1–M5 (M1 next)

Broken down at the start of each milestone, in plan mode, from `docs/SPEC.md`.
