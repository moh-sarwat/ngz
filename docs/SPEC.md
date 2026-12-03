# NGZ — Product & Technical Spec v0.1

Dec 2, 2026 · @Mohamed Sarwat

## Overview

NGZ (from إنجز, "get it done") is an open-source, local-first project log for laptops. You type one line; NGZ works out the project and the kind of entry; status cards, timelines and briefs are built from those entries. Nothing leaves the machine except an optional, explicit model download.

**Principles**

1. **Typing comes first, sorting comes after.** Saving an entry never waits on anything, the AI included.
2. **The AI helps but is never required.** Every feature works with it switched off; it only fills gaps.
3. **Plain files are the truth.** Markdown in a folder you own; everything else can be rebuilt from it.
4. **Keyboard for everything, mouse for everything.** Power users never touch the mouse; new users never need a shortcut.
5. **Nothing on screen that isn't your data.** No decoration, no empty dashboards.
6. **One language, few tools.** TypeScript end to end, so contributors learn one stack.

**Decisions locked on 2 Dec 2026**

| Area | Decision |
| --- | --- |
| Name | NGZ |
| License | Apache-2.0 |
| Platforms (v1) | Windows, macOS, Linux laptops. Phone postponed, but the architecture keeps the door open |
| First home machine | ThinkPad T14 Gen 2a (Ubuntu, 24 GB, no GPU); Mac later |
| Users | Single user; sharing happens through exports |
| Storage | One Markdown file per entry |
| Languages | Arabic first-class, including model output on Arabic input; English is the primary daily language |
| AI hardware floor | 8 GB RAM, no GPU |
| Meeting minutes (MoM) | Typed or pasted text only; no audio in v1 |
| Entry types | update, blocker, decision, meeting, discussion, objection, risk, action, waiting, note |
| Project status | Set manually; the AI suggests |
| Build method | Claude Code writes the code; Mohamed reviews and decides |

## Architecture & stack

NGZ is one Electron app written in TypeScript, plus a CLI that shares the same core library. The model runs in its own process, so a slow or crashed model never freezes typing.

&#91;embedded content: NGZ architecture · UI, main process, AI process, vault, CLI\]

The UI and the CLI never touch each other: both go through `core`, and both meet only in the vault folder.

**Process model**

- **Main process** hosts the core services: vault read/write, the SQLite index, the file watcher, the global capture hotkey and the windows.
- **AI utility process** (Electron `utilityProcess`) loads the model and runs every inference. If it crashes, the main process restarts it; the UI shows "AI offline" and keeps working.
- **Renderer** is the React UI. It talks to the main process through one typed IPC bridge; every call is defined once in `packages/contracts` as a zod schema.
- **CLI** (`ngz`) uses the core library directly on the vault folder. The running app's file watcher sees new files and updates the index.
- **Later, for phones:** an HTTP adapter (Hono) exposes the same contracts over the network. Nothing in the UI changes, because it only knows the contracts.

**Packages (pnpm workspaces)**

| Package | Job | Depends on |
| --- | --- | --- |
| `contracts` | zod schemas for entries, projects and every API call | nothing |
| `core` | vault format, read/write, index, queries, status derivation, migrations | contracts |
| `parser` | syntax tokens, rules, date parsing, the parse pipeline | core, ai |
| `ai` | runtime adapters, model catalog, prompts, grammars | contracts |
| `desktop` | Electron main process, preload bridge, utility process, packaging | core, parser, ai |
| `ui` | React app (capture, project, timeline, brief, review, palette) | contracts |
| `cli` | `ngz init / add / ls / brief / reindex / doctor` | core, parser |
| `eval` | golden datasets, benchmark runner, reports | parser, ai |

**Technology choices**

| Concern | Choice | Why | Rejected |
| --- | --- | --- | --- |
| Desktop shell | Electron + electron-vite + electron-builder | Bundles Node, so the core runs in-process; app size is small next to a 2–4 GB model | Tauri: Rust plus a Node sidecar means two stacks |
| Local AI | node-llama-cpp (llama.cpp bindings), GGUF models | Prebuilt binaries for Windows, macOS and Linux; JSON-schema-constrained output | Ollama as a requirement: a second install for every user (kept as an optional adapter) |
| Other runtimes | OpenAI-compatible adapter | Lets users point NGZ at Ollama, LM Studio or llama-server | — |
| Index & search | better-sqlite3 with FTS5 | Synchronous, fast, mature in Electron | node:sqlite (revisit when stable inside Electron) |
| Frontmatter | `yaml` (eemeli) | Round-trips files without reordering keys | gray-matter: less maintained |
| IDs | ULID | Sortable by time, safe in file names | UUID v4: not sortable |
| File watching | chokidar v4 | Pure JavaScript, one fewer native module | @parcel/watcher |
| Dates | chrono-node for English + NGZ's own Arabic rules | chrono has no Arabic | — |
| UI | React 19, Vite, Radix primitives, cmdk, TanStack Query and Virtual | Largest contributor pool; accessible menus; fast long lists | Svelte: smaller pool |
| Styling | CSS Modules + CSS variables, logical properties only | RTL works by default; no extra tool | Tailwind: one more tool to learn |
| UI text | i18next | Arabic and English from day one | — |
| Repo tooling | pnpm, TypeScript strict, Biome, Vitest, Playwright, Changesets, GitHub Actions | One linter-formatter, one test runner | ESLint + Prettier: two tools |

## Vault format

A vault is a plain folder: one Markdown file per entry, one per project, three small YAML files. The format is NGZ's real public API, so it carries a version number and only changes through a migration plus an ADR.

```text
my-vault/
  ngz.yaml                 format version, locale, AI settings
  types.yaml               entry types (editable)
  people.yaml              handles, display names, aliases
  projects/
    atlas.md               one file per project
  entries/
    2026/12/
      2026-12-02T1420_blocker_01JE8ZK3QF.md
  .ngz/                    index, review queue, corrections (rebuildable, git-ignored)
  .trash/                  deleted entries
```

**Why entries sit in date folders, not project folders:** moving an entry to another project is a one-field edit, not a file move. Sync tools (Syncthing, iCloud, Git) see an edit instead of a delete plus a create, and a project rename never touches folders.

**Entry file**

```markdown
---
v: 1
id: 01JE8ZK3QF7Y2M4N6P8R0T2V4W
type: blocker
project: atlas
occurred: 2026-12-02T14:20:00+03:00
created: 2026-12-02T14:21:07+03:00
people: [sara]
source: typed
parse: {by: llm, model: gemma-4-e2b-q4km, confidence: 0.82, reviewed: false}
---
Payment provider wants the risk review redone before go-live. @sara owns it.
```

| Field | Required | Meaning |
| --- | --- | --- |
| `v` | yes | Format version of this file |
| `id` | yes | ULID; the entry's identity (the file name is cosmetic) |
| `type` | yes | A key from `types.yaml` |
| `project` | no | Project slug; empty means the entry is in the inbox |
| `occurred` | yes | When it happened (defaults to `created`) |
| `created` / `edited` | yes / no | When it was logged / last changed |
| `people` | no | Handles from `people.yaml` |
| `owner`, `due` | no | Used by `action` and `waiting` |
| `resolves` | no | ID of the open loop this entry closes |
| `meeting` | no | ID of the meeting entry this came from (MoM) |
| `tags` | no | Free tags |
| `source` | yes | `typed`, `quick`, `mom`, `cli` or `import` |
| `parse` | no | What filled the fields, the model, confidence, and whether you reviewed it |

**Project file** (`projects/atlas.md`)

```markdown
---
v: 1
slug: atlas
name: Atlas checkout redesign
aliases: [checkout, new checkout, الدفع الجديد]
owner: sara
archived: false
---
Optional free-form description.
```

**Entry types** (`types.yaml`, editable by users and the community)

```yaml
- {key: update,     label: Update,     letter: u, loop: false}
- {key: blocker,    label: Blocker,    letter: b, loop: true}
- {key: decision,   label: Decision,   letter: d, loop: false}
- {key: meeting,    label: Meeting,    letter: m, loop: false}
- {key: discussion, label: Discussion, letter: c, loop: false}
- {key: objection,  label: Objection,  letter: o, loop: true}
- {key: risk,       label: Risk,       letter: r, loop: true}
- {key: action,     label: Action,     letter: a, loop: true, fields: [owner, due]}
- {key: waiting,    label: Waiting on, letter: w, loop: true, fields: [owner, due]}
- {key: note,       label: Note,       letter: n, loop: false}
# System types, not user-editable: status, resolution
```

**Rules that keep the vault safe**

- **Status is derived, never stored twice.** An open loop is open until a later entry names it in `resolves`. Pressing `x` writes a one-line `resolution` entry, so the timeline shows when it closed.
- **Project status lives in entries too.** Setting a status writes a `status` entry (`on-track`, `at-risk`, `blocked`, `paused`, `done` plus a note), so status history appears on the timeline.
- **Slugs are ASCII** (`[a-z0-9-]`); names and aliases can be in any script, Arabic included.
- **Unknown fields are kept** when NGZ rewrites a file, so newer versions and other tools can add fields safely.
- **Broken files are never deleted.** A file that fails to parse appears in a Problems list with the reason.
- **Deleting moves the file to `.trash/`.** Emptying the trash is a separate, confirmed action.
- **Everything in `.ngz/` can be thrown away** and rebuilt with `ngz reindex`.

## Capture & parsing

Enter always saves instantly. Typed tokens and rules fill fields in under 20 ms; the model fills whatever is still missing, in the background, and never overrides what you typed.

**Inline syntax**

| Token | Sets | Examples | Stays in the text? |
| --- | --- | --- | --- |
| `#name` | Project (slug or any alias) | `#atlas`, `#checkout` | No |
| `!x` or `!type` | Entry type (letter or name) | `!b`, `!decision` | No |
| `@handle` | People; for actions, the first one is the owner | `@sara` | Yes, shown as a chip |
| `^when` | When it happened | `^yesterday 3pm`, `^tue`, `^28/11`, `^-2d` | No |
| `due:when` | Due date (actions, waiting) | `due:thu`, `due:15/12` | No |
| `+tag` | Tags | `+legal` | No |

Numeric dates read day-first (28/11) by default, set in `ngz.yaml`.

**Pipeline**

1. **Tokens** (under 5 ms, on every keystroke): chips appear live as you type.
2. **Rules** (under 20 ms): alias matching (exact, then fuzzy on normalised text), type keywords from `types.yaml` ("blocked by", "decided", "waiting for", "متوقف"), and date phrases inside the sentence.
3. **Shortlist**: the 5 most likely projects, found by full-text search over project names, aliases and each project's 20 latest entries.
4. **Model**, only for fields still empty or guessed weakly: it receives the entry, the shortlist, and 3–5 of your own past corrections as examples. Its output is forced into a JSON schema where `project` must be a shortlisted slug or `none`, and `type` must be a known type, so it cannot invent a project.
5. **Merge**: what you typed beats rules, and rules beat the model.

**Timing in the input box**

- After a 600 ms pause, the model's guess appears as faint ghost chips. `Tab` accepts them.
- `Enter` saves at once with whatever is settled. Missing fields are filled in the background.
- **Confidence** comes from agreement between rules, the shortlist score and the model, not from the model's own claim, which is unreliable at this size. High-agreement guesses are applied with a small "unreviewed" marker; low ones go to the **Review queue** (a badge with a count).
- With the AI off, unresolved entries land in the project-less **Inbox** instead.

**Learning from corrections**

- Every fix (in Review, or by editing a chip) is saved to `.ngz/corrections.jsonl` as text, before and after.
- The most similar past corrections become the model's examples, so it learns your vocabulary without fine-tuning.
- When you map the same unknown word to one project three times, NGZ offers to add it as an alias.
- An unknown name that looks like a new project triggers "Create project X?". Projects are never created silently.

**Quick capture**

A global hotkey opens a small floating input from any app: type, `Enter` saves and closes, `Esc` cancels. On Linux under Wayland (your ThinkPad), Electron's global hotkeys are unreliable, so NGZ also ships `ngz capture`, a command you can bind to a GNOME keyboard shortcut.

## Local AI & model evaluation

The default model is picked by a benchmark on an 8 GB, CPU-only machine, not by reputation. The smallest model that passes every gate ships as the default; a larger one is an optional download.

**Runtime**

- node-llama-cpp runs inside the AI utility process. The model loads after the window is visible, stays warm while you work, and unloads after 15 idle minutes (configurable) to free RAM.
- The fixed part of the prompt (instructions and type list) is cached, so each call only processes the entry and the shortlist.
- Models live in the operating system's app-data folder, not in the vault. `models.yaml` lists each model's download URL, size, SHA-256, license, RAM need and eval score. Downloads happen only on an explicit click that shows the size, and the checksum is verified.
- The optional OpenAI-compatible adapter accepts `localhost` by default. A remote address needs an explicit opt-in with a warning, because it breaks "local only".

**What the model does**

| Job | Difficulty | Smallest workable size | Runs |
| --- | --- | --- | --- |
| Pick project and type | Easy | \~2B | Every entry |
| Extract people, dates, owner | Easy–medium | \~2B | Every entry |
| Suggest a project status | Medium | 2–4B | On request, and once a day |
| Write a brief's 2–3 sentence summary | Medium | \~4B | On request |
| Split meeting notes into entries | Hard | 4B or larger | On request, in chunks |

**Evaluation harness (`eval/`)**

- `datasets/core.jsonl`: 300 labelled entries (150 English, 75 Arabic, 75 mixed) about fictional projects, so no real work data enters the public repo. Claude Code drafts them; you review a sample; 30 hard cases are hand-written (ambiguous project, no project, two dates, Kuwaiti dialect).
- `datasets/private/` is git-ignored, for your own real entries.
- `datasets/mom.jsonl`: 20 meeting notes with their expected entries, scored on items found and items invented.
- `pnpm eval --model <id> --set core` writes `report.md` and `results.csv`: accuracy per field and language, JSON validity, latency p50/p95, peak RAM, tokens per second.
- A **rules-only baseline** runs too, so the report shows what the model actually adds.
- Reference machines: an 8 GB CPU-only machine (or a VM capped at 8 GB), your ThinkPad T14, and an M1 Pro.

```json
{"input": "checkout call - provider wants risk review redone, sara on it",
 "projects": ["atlas", "harbor", "office-move"],
 "expected": {"project": "atlas", "type": "blocker", "people": ["sara"], "occurred": null, "due": null}}
```

**Gates for the default model**

| Metric | Gate |
| --- | --- |
| Project accuracy, English | ≥ 90% |
| Type accuracy, English | ≥ 85% |
| Valid JSON | 100% (guaranteed by the grammar) |
| Latency per entry on 8 GB CPU, p50 / p95 | ≤ 1.5 s / ≤ 4 s |
| Peak RAM of the AI process | ≤ 3 GB |
| Project accuracy, Arabic and mixed | ≥ 75%; reported but does not block |

**First-round candidates** (all at Q4\_K\_M quantisation)

| Model | Why it's in the round |
| --- | --- |
| [Gemma 4 E2B and E4B](https://ai.google.dev/gemma/docs/core/model_card_4) | Built for on-device use, trained on 140+ languages (Arabic), Apache 2.0, structured JSON output |
| [MiniCPM5-2B](https://tech-insider.org/ca/minicpm5-2b-vs-qwen3-5-4b-vs-gemma-3-4b-2026/) | Released September 2026; claims the best score among open models under 4B |
| Qwen3.5-4B | Strong structured output in its size class |
| Phi-4-mini | Reasoning-focused comparison point |

Each model's license is checked before it enters `models.yaml`; only permissively licensed models can be the default. New models join through a pull request that includes their eval report, so the community keeps the catalog current.

## UX & keyboard

NGZ is one input box and five screens. Every action has a key, and the keys keep working when an Arabic keyboard layout is active.

**Screens**

| Screen | What it shows | Key |
| --- | --- | --- |
| Capture (home) | The input box on top; today's entries below, grouped by project; the Review badge | `g c` |
| Project | Status card (status, note, date set, AI suggestion if it differs; open loops by type; last 5 decisions; next actions with due dates), then the project's timeline | `g p` (picker) |
| Timeline | All entries by day, filtered by project, type or person; toggle between "when it happened" and "when logged" | `g t` |
| Brief | What changed since a date you pick; export or present | `b` or `g b` |
| Review | AI-filled entries waiting for a yes or a fix | `g r` |
| Command palette | Every command and every project, searchable | `Ctrl/Cmd+K` |

**Keyboard model**

- Two modes, as in Linear: **typing** in the input, and **navigating** lists. `Esc` leaves the input; `n` returns to it.
- All shortcuts live in one registry file. The `?` cheat sheet is generated from it, and users remap keys in `ngz.yaml`.
- Keys bind to physical key positions, not characters, so `g p` works with an Arabic layout active. Two-key sequences time out after 800 ms.

**Shortcut map (v1)**

| Key | Action | Where |
| --- | --- | --- |
| `Ctrl+Alt+N` (configurable) | Quick capture from any app | Anywhere |
| `Ctrl/Cmd+K` | Command palette | App |
| `/` | Search | App |
| `?` | Cheat sheet | App |
| `n` | Focus the input | App |
| `m` | Meeting-notes (MoM) mode | App |
| `Enter` | Save | Input |
| `Shift+Enter` | New line | Input |
| `Tab` | Accept the AI's ghost chips | Input |
| `Ctrl+Enter` | Save exactly as typed, skip the AI | Input |
| `↑` in an empty input | Edit your last entry | Input |
| `j` / `k` | Next / previous item | Lists |
| `Enter` | Open the item | Lists |
| `e` | Edit | Lists |
| `x` | Resolve an open loop | Lists |
| `t` / `p` / `d` | Change type / project / date | Lists |
| `s` | Set project status | Project |
| `a` | Accept the suggestion | Review |
| `Del` | Move to trash, with an undo toast | Lists |
| `Ctrl/Cmd+Z` | Undo | Anywhere |

**Visual design**

- System UI font for Latin text, plus a bundled Arabic font (IBM Plex Sans Arabic or Noto Sans Arabic, both under the SIL Open Font License).
- One accent colour, neutral greys, light and dark themes following the operating system.
- Three type sizes (13, 15, 20 px) on a 4 px spacing grid.
- An entry is one line in a list and expands on focus. The type is a small text label; colour is used only to mark open loops.

**Arabic and right-to-left text**

- Each entry sets its own direction from its first strong character (`dir="auto"`); the UI's direction follows the UI language.
- Chips inside a line are isolated (`<bdi>`), so mixed Arabic and English lines don't scramble.
- Search normalises Arabic at index and query time: alef forms, taa marbuta, alef maqsura, diacritics and tatweel.
- Dates accept Eastern Arabic numerals (٢٨/١١) and Arabic day words.
- Layout uses CSS logical properties only, so flipping to Arabic needs no extra CSS.

**Accessibility**: full keyboard access, visible focus rings, ARIA through Radix, WCAG AA contrast, and reduced motion respected.

**First run**: pick or create a vault folder, then type a few project names. The model download is offered with its size and can be skipped. A short guided first entry teaches the syntax ("try `#demo !d launch moves to March`").

## Meeting notes, status & briefs

Meeting notes become one meeting entry plus one entry per item; briefs are assembled from entries by rules, with an optional AI paragraph you can edit before exporting.

**Meeting-notes (MoM) mode** (`m`)

- The first line is the header: `Atlas sync #atlas ^today with @sara @omar`.
- Every following line becomes one entry. Prefixes set the type: `d:` decision, `b:` blocker, `a:` action, `o:` objection, `r:` risk, `w:` waiting, `u:` update. A `#project` on a line overrides the header's project.
- Lines with no prefix are classified by the model; with the AI off they become discussion entries.
- **Pasted notes**: paste raw paragraphs and press `Ctrl+Shift+S` (Split). The model breaks them into items in chunks of about 1,500 words, then classifies each item.
- **Review table** before anything is saved: one row per item, edited by keyboard. `Ctrl+Enter` accepts all and writes one `meeting` entry plus the item entries, each linked by `meeting: <id>`.
- The raw notes are kept in the meeting entry's body, so nothing typed is ever lost.

**Status suggestion**

- Rules propose a status: **blocked** if a blocker has been open over 7 days; **at risk** if actions are overdue or open risks and objections pile up; **on track** otherwise. No entries for 14 days shows a "stale" flag, not a status.
- When the proposal differs from the status you set, the card shows it with a one-sentence reason written by the model, e.g. "AI suggests At risk: 2 overdue actions, a blocker open 12 days". Press `s` to apply or ignore it.
- Thresholds live in `ngz.yaml`.

**Briefs** (`b`)

- **Scope**: one project, several (picked or by tag), or all active projects for a weekly brief.
- **Since**: 7 days, 14 days, a date you pick, or since your last exported brief (NGZ records when you export).
- **Sections, built by rules**: current status and any change; decisions; new and resolved blockers; open loops with their age; actions due in the next 14 days; highlights from the timeline.
- **Optional AI summary** at the top, labelled as AI-written, editable before export.

**Exports and presenting**

| Format | For |
| --- | --- |
| Markdown / rich-text copy | Pasting into email, Teams or a document |
| Single self-contained HTML file | Sending a brief that opens anywhere |
| PDF | Formal sharing; printed from the same HTML |
| Present mode | Full screen, one project per screen, arrow keys, large type, for meetings |

Export templates live in the vault (`templates/`), so users can restyle them, and all formats render Arabic right to left.

## Engineering, security & open source

Quality checks are automated, so Claude Code can work in small pull requests and your review focuses on behaviour and decisions.

**Testing**

- **Unit tests (Vitest)**: tokens, rules, English and Arabic dates, vault read/write, status derivation.
- **Property tests (fast-check)**: any entry written and read back comes out identical, and unknown fields survive.
- **Index tests**: rebuild from 10,000 generated entries and compare query results.
- **End-to-end (Playwright driving Electron)**: capture to project view; meeting-notes accept-all; brief export.
- **AI**: CI uses a mock adapter that returns fixtures, because CI machines are too slow for real models. The real eval runs locally, and always before the default model changes.
- **Golden files** for every export format.

**Performance budgets**

| Measure | Budget |
| --- | --- |
| Launch until you can type | ≤ 2 s (the model loads afterwards) |
| `Enter` until the file is on disk | ≤ 50 ms |
| Search over 50,000 entries | ≤ 100 ms |
| Full reindex of 10,000 entries | ≤ 15 s |
| App memory without the model | ≤ 300 MB |
| AI latency and memory | The eval gates above |

**Security & privacy**

- No telemetry. The only network traffic is a model download you click, and an update check you opt into.
- Electron hardening: context isolation on, Node integration off, sandboxed renderer, strict Content Security Policy, no remote content. The preload script exposes only the contracts bridge.
- Every IPC input is validated with zod.
- Model files are verified by SHA-256 before loading.
- Logs never contain entry text by default.

**Packaging & releases**

- electron-builder produces a Windows installer, a macOS DMG (Apple Silicon and Intel), and a Linux AppImage plus `.deb`.
- Updates come from GitHub Releases, opt-in.
- Versions follow semver. The vault format has its own version number, separate from the app's.
- **Signing**: macOS notarisation needs a paid Apple Developer account, and unsigned Windows installers trigger SmartScreen warnings. 0.x releases ship unsigned with clear install notes; signing comes before 1.0.

**Open-source setup**

- README (what it is, screenshot, install, a 60-second tour), CONTRIBUTING, Code of Conduct (Contributor Covenant), SECURITY, LICENSE (Apache-2.0) and NOTICE.
- Issue templates for bugs, features and model eval reports, plus a pull-request checklist.
- `docs/`: SPEC, VAULT\_FORMAT, `adr/` (architecture decision records), and a generated SHORTCUTS file.
- Contributors sign off commits (DCO) instead of signing a CLA.
- **Extension points in v1, without a plugin system**: `types.yaml`, `templates/`, `models.yaml`, shortcut remapping, and the OpenAI-compatible adapter. A real plugin API waits until the core settles.

**How Claude Code works on it**

- `CLAUDE.md` at the root holds the commands, the package map and the rules below. Every session reads it.
- **Rules**: `core` never imports Electron. Every UI string goes through i18next. CSS uses logical properties only. Every new action is registered with a key. Any vault format change needs a migration, an ADR and a test. A new dependency is justified in the pull request. Every change ships with tests.
- **Unit of work**: one task is one branch and one pull request, ideally under 400 changed lines. Claude Code writes what changed, why, and how to test it; you review by running `pnpm dev`.
- Each milestone starts in plan mode, and every decision you make is recorded as an ADR, so later sessions inherit the context.

## Roadmap

Six milestones, each closed by a gate you can check. NGZ replaces paper at M1, before any AI exists; the model only enters at M3, after the bake-off has picked it.

NGZ becomes usable daily at M1; the AI arrives at M3
M0 · Foundations
Monorepo, CI on Windows, macOS and Linux, vault format v1, core read/write, index, CLI

Gate: CLI adds entries with syntax; files round-trip; 10k reindex ≤ 15 s; CI green on all 3

M1 · Desktop app, no AI
Capture, projects, timeline, status card, shortcuts, palette, quick capture, AR/EN UI

Gate: you use it daily for a week without AI; Enter-to-disk ≤ 50 ms

M2 · Model bake-off
Eval datasets, benchmark runner, runtime adapter, model catalog, rules-only baseline

Gate: an ADR names the default model, or rules-only, backed by its eval report

M3 · AI in the app
AI process, ghost chips, background fill, Review queue, corrections, status suggestions

Gate: the default model passes every eval gate inside the app, not just the harness

M4 · Meetings and briefs
Meeting-notes mode, paste-and-split, briefs, Markdown/HTML/PDF export, present mode

Gate: a real week of meeting notes and a weekly brief, produced end to end

M5 · Public 0.1
Installers for 3 operating systems, README and docs, contribution setup, first release

Gate: a newcomer installs and logs a first entry within 5 minutes using the README

Milestones are sequential; no dates are set yet, because Claude Code's pace on M0 will show what's realistic. Each milestone opens with a plan-mode session and closes with its gate checked by you.

## Risks, non-goals & open questions

The biggest risk is a 2B model being too slow or inaccurate on an 8 GB CPU machine. The design absorbs that: rules work alone, and the model never blocks typing.

| Risk | Mitigation |
| --- | --- |
| Small models miss the project gates | Shortlist of 5 plus learning from corrections. If no model passes, ship rules-only by default and the AI as opt-in |
| Slow CPU prompt processing on 8 GB | Cached prompt prefix, short shortlist, background fill; typing never waits |
| Weak Arabic output from 2B models | Arabic is reported, not gating; a larger optional model |
| Wayland blocks global hotkeys | `ngz capture` bound to a GNOME shortcut |
| Native modules (SQLite, llama.cpp) break Electron builds | Build all three operating systems in CI from M0 |
| Users sync the vault themselves and edit one entry on two machines | One file per entry keeps this rare; a conflicting copy appears in Problems, never silently merged |
| Scope creep | The non-goals below |
| Small maintainer team once public | Config-based extension, strong docs, "good first issue" labels |

**Not in v1**: phones, multiple users or a sync service, audio transcription, calendar or email integration, a plugin API, cloud AI.

## Decided questions

Answered by Mohamed on 2026-12-03 and recorded in [ADR-0006](adr/0006-open-questions-answered.md).

| Question | Answer |
| --- | --- |
| Default quick-capture hotkey | `Ctrl+Alt+N`, configurable |
| First day of "this week" in briefs | Sunday by default; `week_start` in `ngz.yaml` changes it |
| GitHub home | https://github.com/moh-sarwat/ngz |
| Wordmark | The N rotated into a Z; designed later |
| Import of existing notes (Markdown, CSV) | Later, not in v1 |
| Opt-in automatic Git commits of the vault as a backup | Yes; scheduled when M1 is broken down |
