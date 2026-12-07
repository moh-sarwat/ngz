# NGZ vault format — version 2 (normative)

This document defines what NGZ reads and writes on disk. It is the project's public API:
other tools (Obsidian, scripts, sync tools) depend on it. Changes require a format version
bump, a migration in `packages/core`, an ADR and tests.

"MUST", "SHOULD" and "MAY" are used in their usual specification sense.

## 1. Layout

```
<vault>/
  ngz.yaml          vault config (required; its presence marks a folder as a vault)
  types.yaml        entry type definitions (required)
  people.yaml       people (optional; created on first @mention)
  projects/<slug>.md
  entries/YYYY/MM/<file>.md
  templates/        export templates (optional)
  .ngz/             derived, local, disposable (git-ignored)
  .trash/           deleted entries and projects, same relative paths
```

## 2. General file rules

- Encoding UTF-8. NGZ writes no BOM and LF line endings; it MUST accept a BOM and CRLF on read.
- Entry and project files are Markdown with YAML frontmatter between two `---` lines.
- Timestamps are ISO 8601 with a UTC offset (`2026-12-02T14:20:00+03:00`). Dates without
  time (`due`) are `YYYY-MM-DD`.
- When NGZ rewrites a file it MUST keep unknown keys, keep existing key order, and append
  new known keys in the order of the tables below. Empty or null fields are omitted.
- NGZ MUST NOT rewrite a file it failed to parse. Such files are listed in Problems.

## 3. Entries

**File name**: `entries/YYYY/MM/YYYY-MM-DDTHHmm_<type>_<first 10 chars of id>.md`, from
`occurred` at creation, in local time. The name is cosmetic: identity is `id`.
NGZ MUST NOT rename entry files after creation (avoids churn in sync tools).

| Key | Type | Required | Rules |
| --- | --- | --- | --- |
| `v` | integer | yes | Entry file version, `1` (format 2 did not change entries) |
| `id` | string | yes | ULID, 26 chars, unique in the vault |
| `type` | string | yes | A `key` in `types.yaml`, or a system type (§6) |
| `project` | string | no | A project slug; absent = Inbox |
| `occurred` | timestamp | yes | When it happened; defaults to `created` |
| `created` | timestamp | yes | When it was logged |
| `edited` | timestamp | no | Last content or field change |
| `people` | string[] | no | Handles from `people.yaml` |
| `owner` | string | no | A handle; for types whose `fields` include `owner` |
| `due` | date | no | For types whose `fields` include `due` |
| `resolves` | string | no | `id` of an open-loop entry this one closes |
| `meeting` | string | no | `id` of the `meeting` entry this came from |
| `status` | string | no | Only on `status` entries: `on-track`, `at-risk`, `blocked`, `paused`, `done` |
| `tags` | string[] | no | Lowercase, `[a-z0-9-]` |
| `source` | string | yes | `typed`, `quick`, `mom`, `cli`, `import` |
| `parse` | map | no | `{by: tokens\|rules\|llm\|user, model?, confidence?, reviewed: bool}` |

**Body**: free Markdown, the entry's text. `@handle` mentions stay in the body.

Example:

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

## 4. Projects

File `projects/<slug>.md`. Slug: `^[a-z0-9]+(-[a-z0-9]+)*$`, max 40 chars, unique.

| Key | Type | Required | Rules |
| --- | --- | --- | --- |
| `v` | integer | yes | Project file version: `2`, or `1` from a format 1 vault |
| `slug` | string | yes | Equals the file name stem |
| `name` | string | yes | Display name, any script |
| `aliases` | string[] | no | Any script; matched case- and diacritic-insensitively |
| `owner` | string | no | A handle |
| `archived` | boolean | no | Default `false` |
| `importance` | string | no | `high`, `normal` or `low`; absent = `normal` (format 2) |
| `related` | string[] | no | Slugs of related projects, set by hand (format 2) |

Body: optional description. Project status is NOT stored here (see §7).

A `related` slug with no project file, or the project's own slug, is ignored, not a Problem.
Links NGZ works out itself (from people and tags two projects share) are never stored
(ADR-0027). NGZ writes `importance` and `related` only in a format 2 vault, at `v: 2`; it
reads them from a `v: 1` file too.
Renaming a slug is a vault operation (`ngz project rename`) that rewrites the project
file name, the `project` key of every entry and the slug in every other project's
`related`, after writing a backup list to `.ngz/`.

## 5. people.yaml

```yaml
- {handle: sara, name: Sara Haddad, aliases: [سارة]}
```

Handle: `^[a-z0-9]+(-[a-z0-9]+)*$`. Unknown `@handles` typed by the user are added with
`name` equal to the handle.

## 6. types.yaml

```yaml
- {key: blocker, label: Blocker, label_ar: عائق, letter: b, loop: true,
   keywords: [blocked, stuck, "can't proceed", متوقف], fields: []}
```

| Key | Rules |
| --- | --- |
| `key` | `^[a-z][a-z0-9-]*$`, unique |
| `label`, `label_ar` | Display names |
| `letter` | One lowercase letter, unique; used in `!x` and MoM prefixes |
| `loop` | `true` = an open loop until resolved |
| `keywords` | Optional hints for the rules stage |
| `fields` | Optional subset of `[owner, due]` |

**System types** (always present, not in `types.yaml`, not user-editable):
`status` (carries `status`), `resolution` (requires `resolves`).

## 7. Derived state (never stored in source files)

- An entry of a `loop: true` type is **open** until another entry has `resolves: <its id>`.
- A project's **status** is the `status` value of its latest `status` entry by `occurred`;
  none = `unset`.
- An entry belongs to the **Inbox** when `project` is absent.
- Everything derived lives in `.ngz/` and can be deleted and rebuilt (`ngz reindex`).

## 8. ngz.yaml

```yaml
format: 2
locale:
  date_order: DMY        # DMY | MDY | YMD for numeric dates like 28/11
  week_start: sunday
ai:
  enabled: true
  model: null            # a models.yaml id, set after download
  idle_unload_minutes: 15
status_rules:
  blocked_after_days: 7
  stale_after_days: 14
shortcuts: {}            # user remaps: {action-id: "Ctrl+Alt+N"}
```

`shortcuts` maps an action id to keys written as English key labels: `Ctrl+Alt+N`, `Mod+K`
(Ctrl, or Cmd on macOS), `?`, `G P` (two keys in a row). They bind to key positions, so they
work with any layout. A remap NGZ cannot use is ignored with a warning and that action keeps
its default (ADR-0021). The quick-capture key (`capture.quick`) works from every app, so it
must be one key with Ctrl, Alt, Cmd or Mod (ADR-0029). The action ids are listed in
`docs/SHORTCUTS.md`.

## 9. .ngz/ (local, disposable)

`index.sqlite` (entries, projects, FTS5 with Arabic normalisation), `corrections.jsonl`,
`review.json`, `state.json` (e.g. last brief export time), `renames/` (the backup lists
of `ngz project rename`), `backup/` (copies made by `ngz migrate`). All git-ignored.

## 10. Conflicts and problems

- Two files with the same `id` (e.g. a sync tool's conflict copy): both are listed in
  Problems; neither is auto-merged or deleted.
- A file with invalid frontmatter, an unknown `type`, or a `project` slug with no project
  file: listed in Problems with the reason; still searchable as text where possible.

## 11. Versioning

`ngz.yaml: format` is the vault version; `v` is per file. NGZ reads all older versions,
migrates on explicit user confirmation (`ngz migrate`, with a backup to `.ngz/backup/`),
and refuses to write to a vault newer than it understands.

An upgrade copies every file it changes to `.ngz/backup/<UTC time>_format-<n>/` first,
keeping each file's path. It never rewrites a file it cannot parse: such a file keeps its
old `v`, which the new format still reads. `format` in ngz.yaml changes last, so an upgrade
that stopped part way still says the old format, and running it again finishes it.

| Format | Changes | Upgrade |
| --- | --- | --- |
| 1 | First version | — |
| 2 | Projects: `importance`, `related` (ADR-0027) | Sets `v: 2` in project files, then `format: 2`; nothing else changes |
