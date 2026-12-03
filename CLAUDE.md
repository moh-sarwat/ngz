# CLAUDE.md — working on NGZ

NGZ (from إنجز, "get it done") is an open-source, local-first project log for laptops.
The user types one line; NGZ works out the project and entry type, and builds status
cards, timelines and briefs from plain Markdown files. Local AI helps but is never required.

The owner (Mohamed) does not write code. You write all of it; he reviews behaviour and
makes decisions. Your job is to make his review easy and his decisions explicit.

## Read these first

| File | What it is | Authority |
| --- | --- | --- |
| `docs/SPEC.md` | Full product and technical spec v0.1 | Intent. If code and spec disagree, ask. |
| `docs/VAULT_FORMAT.md` | The on-disk format | **Normative.** Never deviate without a migration + ADR. |
| `docs/ROADMAP.md` | Milestones and the current task list | What to work on next. |
| `docs/adr/` | Decisions already made, and why | Do not reopen a decision without saying so. |

## Locked decisions (do not change without asking)

TypeScript end to end · Electron desktop app (Windows, macOS, Linux) · single user ·
one Markdown file per entry · Arabic first-class (RTL, Arabic search, Arabic dates) ·
local AI via node-llama-cpp, must be useful on 8 GB RAM with no GPU · AI is optional,
everything works with it off · Apache-2.0 · no phone app in v1 · no telemetry.

## Repo map (target)

```
packages/
  contracts/   zod schemas: Entry, Project, Person, TypeDef, VaultConfig, every API call
  core/        vault read/write, SQLite index, queries, derived state, migrations
  parser/      tokens (#project !type @person ^date due: +tag), rules, dates, pipeline
  ai/          runtime adapters (node-llama-cpp, OpenAI-compatible), model catalog, prompts
  ui/          React app
  desktop/     Electron main, preload, AI utility process, packaging
  cli/         `ngz` command
  eval/        datasets, benchmark runner, reports
examples/vault/  a small fictional vault used in docs and tests
docs/
```

Dependency direction: `contracts` ← `core` ← `parser` ← `desktop`/`cli`; `ui` depends
only on `contracts`. **`core` and `parser` never import Electron or React.**

## Commands (create these in M0.1)

```
pnpm install
pnpm dev          # desktop app with hot reload (from M1)
pnpm test         # vitest, all packages
pnpm perf         # timing checks (`*.perf.ts`), run alone; in CI after test
pnpm e2e          # builds the app, then Playwright launches it (from M1)
pnpm lint         # biome check
pnpm typecheck    # tsc -b
pnpm eval --model <id> --set core   # from M2
pnpm build        # installers via electron-builder (from M5)
```

## Approved stack

Node LTS · pnpm workspaces · TypeScript strict · Biome · Vitest · fast-check · Playwright ·
Changesets · zod · `yaml` (eemeli) · `ulid` · better-sqlite3 (FTS5) · chokidar v4 ·
chrono-node · React 19 · Vite · electron-vite · electron-builder · Radix primitives ·
cmdk · TanStack Query + Virtual · i18next · node-llama-cpp · Hono (later, phone adapter).

Pin exact current stable versions when scaffolding and record them in ADR-0001.
**Any dependency not on this list needs a one-line justification in the PR and Mohamed's OK.**

## Hard rules

1. **Never lose user data.** Never delete a vault file; move it to `.trash/`. Never
   rewrite a file you could not parse. Preserve unknown frontmatter keys and key order.
2. **The vault format is the public API.** Any change → bump version, write a migration,
   an ADR and tests. See `docs/VAULT_FORMAT.md`.
3. **Saving never waits.** Enter-to-disk ≤ 50 ms. AI runs after, in the background.
4. **AI is optional.** Every feature must work with AI disabled; test both paths.
5. **No network** except the model download the user clicks and the opt-in update check.
   No telemetry, no remote content in the renderer.
6. **Electron hardening:** contextIsolation on, nodeIntegration off, sandboxed renderer,
   strict CSP, preload exposes only the typed contracts bridge, validate every IPC input with zod.
7. **i18n + RTL:** every UI string through i18next (en + ar). CSS logical properties only
   (`margin-inline-start`, never `margin-left`). Entries render with `dir="auto"`.
8. **Keyboard first:** every user action is registered in the shortcut registry with a key,
   bound by physical key (`KeyboardEvent.code`) so shortcuts work on an Arabic layout.
9. **Tests ship with every change.** Tests never touch a real vault; use temp dirs.
10. **No real work data in the repo.** Examples and eval datasets use fictional projects.
    `eval/datasets/private/` is git-ignored.

## Conventions

- ESM, named exports, kebab-case file names, tests beside code as `*.test.ts`.
- No `any`. Parse external data (files, IPC, model output) with zod at the boundary.
- Errors: throw `NgzError` with a stable `code` (e.g. `VAULT_PARSE_FAILED`); never swallow.
- Conventional Commits, signed off (`git commit -s`, DCO).
- Small PRs: one task per branch, ideally < 400 changed lines.

## How to work

1. Start each milestone in **plan mode**: read the docs, propose the task breakdown, wait for OK.
2. One task at a time. Before coding, state the task, the files you'll touch, and how it will be tested.
3. When a choice isn't covered by the spec or an ADR, **ask** with 2–3 options and your
   recommendation. Record the answer as a new ADR (`docs/adr/NNNN-title.md`).
4. Finish each task with: what changed, why, how Mohamed can see it (exact command or
   clicks), and any follow-ups. Tick the task in `docs/ROADMAP.md`.

## Definition of done

- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test` pass locally and in CI on all three OSs
- [ ] New behaviour has tests; AI-off path tested where relevant
- [ ] No hard rule broken; vault format untouched or migrated + ADR
- [ ] UI strings in en + ar; RTL checked; every new action has a shortcut
- [ ] ROADMAP ticked; ADR written for any decision made
