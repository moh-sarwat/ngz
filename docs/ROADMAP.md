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

## M1 — Desktop app, no AI (in progress)

Broken down 2026-12-03; decisions in ADR-0017. Not in M1: ghost chips, Review queue and AI
status suggestions (M3); meeting-notes mode, briefs, exports, present mode (M4); installers
(M5). `Tab` and `Ctrl+Enter` are registered but act as a plain save until the AI exists.

- [x] **M1.1 Electron shell.** electron-vite in `desktop`, React 19 + Vite in `ui`; hardened
      window (context isolation, no Node integration, sandbox, strict CSP, no remote
      content); better-sqlite3 loads inside Electron on all 3 OSs; `pnpm dev`. CI builds the
      app and launches it once with Playwright. ADR-0001 gets the pinned versions.
- [x] **M1.2 Typed bridge.** (ADR-0018) API call schemas in `contracts`; main-process handlers validate
      every input with zod; preload exposes only `call` and `on`; renderer client.
- [x] **M1.3 Shared capture and vault service.** (ADR-0019) `ngz add`'s steps move to `captureEntry` in
      `parser` (CLI output unchanged); the main process keeps one index, current through a
      chokidar watcher, and tells the UI when the vault changes. Save timed ≤ 50 ms.
- [x] **M1.4 UI foundation.** i18next en + ar; UI direction follows the language; light and
      dark themes; 13/15/20 px on a 4 px grid; IBM Plex Sans Arabic; a check that fails on
      physical CSS properties (`margin-left` and friends). Split into two PRs; language,
      accent and digits follow ADR-0020.
  - [x] **M1.4a Language.** i18next en + ar; the language starts as the OS's and a choice is
        saved in the app's settings (`settings.get`/`settings.set`); `lang` and `dir` follow
        it; Western digits in Arabic; error messages translated, codes kept in `<bdi>`.
  - [x] **M1.4b Look.** Light and dark themes with the teal accent; 13/15/20 px on a 4 px
        grid; IBM Plex Sans Arabic; the check for physical CSS properties.
- [x] **M1.5 Shortcut registry.** One registry; physical keys (`KeyboardEvent.code`); two-key
      sequences time out at 800 ms; typing and navigating modes; remaps from `ngz.yaml`;
      `?` cheat sheet and a generated `docs/SHORTCUTS.md`. Split into two PRs; key names and
      remaps follow ADR-0021.
  - [x] **M1.5a Registry and keys.** The registry in `contracts`; English key labels read
        as physical keys; typing and navigating modes; 800 ms sequences; remaps from
        `ngz.yaml` (`shortcuts.get`), unusable ones listed with the reason; `Mod+Shift+L`
        switches the language.
  - [x] **M1.5b Cheat sheet.** `?` shows every action and its keys, in en and ar; a
        generated `docs/SHORTCUTS.md` that a test keeps current (`pnpm test -u` rewrites
        it). `Esc` closes it (`dialog.close`, a new action).
- [x] **M1.6 First run.** Pick or create a vault, type a few project names, a guided first
      entry. The app remembers the vault in its own settings (app-data, not the vault).
      Split into two PRs; the choices follow ADR-0022.
  - [x] **M1.6a Choosing the vault.** `vault.status`, `vault.open`, `vault.create` through
        the system folder dialog (the page never sends a path); a new vault only in an empty
        folder; the choice kept in `settings.json`, `NGZ_VAULT` still overrides it;
        `project.add`; `vault.switched` event.
  - [x] **M1.6b First-run screens.** Pick or create; project names with slugs filled in;
        the guided first entry; en + ar; a shortcut for every action (`Mod+O`, `Mod+N`,
        `Mod+Shift+Enter`; ADR-0022 addendum).
- [x] **M1.7 Capture screen (`g c`).** Live chips while typing, `Enter` saves, `Shift+Enter`
      new line, `↑` edits the last entry; today's entries by project; hints as in `ngz add`,
      including "Create project X?". Projects are never created silently.
      Split into two PRs; the choices follow ADR-0023.
  - [x] **M1.7a Input, chips and hints.** `entry.preview` reads a line without saving it;
        chips under the input, fields the rules found marked as found; hints in en + ar, a
        dashed border when something typed is not understood; `Enter`, `Tab` and
        `Mod+Enter` save, `Shift+Enter` adds a line; "Create project X?" offered live,
        `Alt+Enter` (`entry.createProject`) creates it and saves into it.
  - [x] **M1.7b Today and editing.** Today's entries by project under the input (logged or
        happened today); `↑` in an empty input edits the newest entry in the vault, `Enter`
        saves over the same file, `Esc` cancels (ADR-0023 addendum).
  - [x] **M1.7c Suggestions and `!status`.** After `#`, `!` and `@` a list offers projects,
        types and statuses, and people; `Tab`/`Enter` choose, `Esc` hides. `!status at risk`
        reads the status from the words; a line with no status word still saves, with a hint
        (added after M1.9a, from Mohamed's testing; ADR-0023 addendum).
- [x] **M1.8 Lists and entry actions.** Long lists stay fast; `j`/`k`/`Enter`/`e`; `x`
      resolves (a `resolution` entry); `t`/`p`/`d` change type, project, date; `Del` moves to
      the trash with an undo toast; `Ctrl/Cmd+Z` undoes.
      Split into three PRs; the choices follow ADR-0024.
  - [x] **M1.8a Moving through lists.** One shared list, only rows near the screen in the
        page; `j`/`k` move, `Enter` opens an entry in place (`Enter`/`Esc` folds it),
        `e` opens it in the capture input (`entry.read`); today's entries use it.
  - [x] **M1.8b Changing entries.** `x` resolves with an optional note; `t`/`p`/`d` change
        type, project and date (`d` the due date where the type has one); small lists for
        `t` and `p`, typed words for `d` (ADR-0024 addendum).
  - [x] **M1.8c Trash and undo.** `Del` moves to `.trash/` with an undo toast; `Ctrl/Cmd+Z`
        undoes every list action of this session; putting a file back from `.trash/`
        (ADR-0024 addendum: in a text box `Ctrl/Cmd+Z` undoes typing; no limit on the history).
- [x] **M1.9 Project screen (`g p`).** Picker; status card (status, note, date set; open loops
      by type; last 5 decisions; next actions with due dates); timeline; `s` sets status (a
      `status` entry); add and rename projects.
      Split into three PRs; the choices follow ADR-0025.
  - [x] **M1.9a The screen.** `g p` opens a filter list of projects; the status card (status,
        note, date set; open loops counted by type; next actions by due date; last 5
        decisions) and the timeline, as one list; `project.list`, `project.view`.
  - [x] **M1.9b Setting the status.** `s` lists the five statuses, then asks for an optional
        note; saves a `status` entry (ADR-0025 §10–12: `1`–`5` pick, a visible button,
        `Ctrl/Cmd+Z` takes it back).
  - [x] **M1.9c Adding and renaming projects.** Add a project from the picker; one box for
        name and slug, a slug change confirmed and run as `ngz project rename` (ADR-0025
        §13–15: `Alt+Enter` in the picker, `r` on the screen, the entry count asked first).
- [x] **M1.10 Timeline (`g t`).** All entries by day; filter by project, type, person; switch
      between "when it happened" and "when logged".
      Split into two PRs; the choices follow ADR-0026.
  - [x] **M1.10a The screen.** `g t` shows every entry under a heading per day, each row with
        its `#project`, in the shared list; `w` (and two buttons) switch between when it
        happened and when logged; `timeline.view`.
  - [x] **M1.10b Filters.** `f` opens a filter box that takes `#project !type @person`
        tokens, with the capture screen's suggestions (ADR-0026 §1; addendum: applied as
        typed, unknown tokens left out and named, kept while the app runs, `Shift+F` clears).
- [x] **M1.11 Palette, search, Inbox, Problems.** `Ctrl/Cmd+K` with every command and
      project; `/` search with Arabic matching; Inbox; Problems (what `ngz doctor` prints).
      Split into three PRs; the choices follow ADR-0028.
  - [x] **M1.11a Search.** `/` opens a search screen: matching entries by day as you type,
        Arabic folded, in the shared list; the newest 1000, unreadable matches counted;
        `search.run`.
  - [x] **M1.11b Inbox and Problems.** `g i` with a count in the top bar, `p` gives a
        project; `g x` with a warning in the top bar, each file's reason and "Show in folder"
        (ADR-0028 addendum: `o` shows the file, plain reason then the parser's words).
  - [x] **M1.11c Palette.** `Ctrl/Cmd+K` with every command and project (archived ones
        too, ADR-0025), then "Search entries for …" (ADR-0028 addendum: the app's and the
        screen's commands, then projects, the search row always last once typed).
- [x] **M1.12 Quick capture.** `Ctrl+Alt+N` (remappable) opens a small input from any app;
      `Enter` saves and closes, `Esc` cancels; tray icon. `ngz capture` opens the same window,
      for a GNOME shortcut on Wayland.
      Split into three PRs; the choices follow ADR-0029.
  - [x] **M1.12a The window and the key.** `Ctrl+Alt+N` (remappable, one key with a
        modifier) opens the capture input alone over any app; "Saved to #project" for 0.6 s,
        then it closes; `Esc` cancels; a warning when another app holds the key.
  - [x] **M1.12b Tray.** Tray icon (Open, Quick capture, Quit); closing the main window keeps
        NGZ in the tray, with a note the first time; "Start NGZ when I log in", off by default
        (ADR-0029 addendum: placeholder icon until M5, a dialog once, `Mod+Q` quits).
  - [x] **M1.12c `ngz capture`.** Opens the quick-capture window, starting NGZ if needed
        (ADR-0031: NGZ leaves a note saying where it runs from; `NGZ_APP` overrides it).
- [x] **M1.13 Git backup.** Opt-in setting using the installed `git`; commits run in the
      background after saves and never slow one down; failures are shown, saving goes on.
      Split into two PRs; the choices follow ADR-0032.
  - [x] **M1.13a The backup.** Turning it on sets the repository up (`git init`, `.ngz/` in
        `.gitignore`; a vault inside another repository is refused) and commits; then a
        commit a minute after the last change, and on quit. Local only, nothing pushed. Kept
        per vault on this computer; "Back up with Git" in the tray; `backup.status`,
        `backup.set`, `backup.changed`.
  - [x] **M1.13b In the app.** A palette command with its own key, and a warning in the top
        bar while commits are failing, with Git's words. `Mod+Shift+B`, switching at once
        (ADR-0032 addendum).
- [ ] **M1.15 Importance and related projects.** (ADR-0027, done before M1.14) Vault format 2:
      optional `importance: high | normal | low` and `related: [slug]` in project files, with
      the migration and tests; set both from the project screen, each with a key; a slug
      rename rewrites `related` too. Split into two PRs (ADR-0027 addendum).
  - [x] **M1.15a Format 2.** The two keys, `ngz migrate` (alone it lists what would change;
        `--yes` copies to `.ngz/backup/` first, then upgrades), new vaults at format 2, new
        projects at their vault's version, and renames that rewrite `related`.
  - [ ] **M1.15b On the project screen.** Set importance and related projects, each with a
        key; the first time, NGZ asks to upgrade a format 1 vault.
- [ ] **M1.16 Projects board.** (ADR-0027, done before M1.14) Project cards with status,
      importance and open loops, ordered by last activity, name or importance, one key to
      switch; places are `+tags`, found by the timeline filter and search.
- [ ] **M1.14 `pnpm app` and end-to-end tests.** A local unpacked build to use daily;
      Playwright: first run → capture → project view, delete + undo, quick capture;
      Enter-to-disk (≤ 50 ms) and launch-to-typing (≤ 2 s) measured in the real app.
- [ ] **M1 gate:** Mohamed uses the app daily for a week without AI; fixes land as small PRs.

## M2–M5

Broken down at the start of each milestone, in plan mode, from `docs/SPEC.md`.

After the M1 gate, placed when M2 is planned: **the Map** (ADR-0027 §5), a layout of the
Projects board where cards light up as keywords are typed and lines show written and
derived links between projects.

Also placed when M2 is planned: **guided tours**, in-app walk-throughs of NGZ's features,
step by step, whenever you want them. Each step shows the real keys from the shortcut
registry, including remapped ones. The tours work offline, with nothing loaded from the
network, in English and Arabic. A tour library (driver.js or similar) needs an OK and an
ADR. A local-AI assistant that suggests next steps may come later, and the tours must work
without it.
