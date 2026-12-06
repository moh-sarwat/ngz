# ADR-0027: Importance, related projects, the Projects board and the Map

- Status: accepted (Mohamed, 2026-12-06); built in M1.15, M1.16 and after the M1 gate
- Date: 2026-12-06

## Context

While M1.10 (the timeline) was being built, Mohamed asked for more ways to look at the vault:
projects sorted by name or by importance; a "map" where project cards float, light up as
keywords are typed, and show how projects relate; and finding things by people and places.
Views can be added at any time, since they are built from the vault. What is costly to
change later is the vault format, so the format questions are settled now.

## Decision

1. **Importance belongs to projects, in three levels** (Mohamed). The project file gets an
   optional `importance: high | normal | low`; absent means `normal`. Entries have no
   importance: their type (blocker, risk, …) already says how much they matter.
2. **Related projects are written and derived** (Mohamed). The project file gets an
   optional `related: [slug, …]`, set from the app. Beside those, NGZ works out lighter
   links itself, from people and tags two projects share; derived links are never stored.
   A slug rename (ADR-0015) rewrites `related` lists too.
3. **Places are tags for now** (Mohamed): `+cairo-office`. Tags are already parsed, filtered
   and searched, so places need no format change. A place type, like people.yaml, comes only
   if tags turn out not to be enough.
4. **The timeline stays about entries** over time (ADR-0026). Sorting *projects* by name or
   importance is a projects view: the **Projects board**, a screen of project cards ordered
   by last activity, name or importance, with a key to switch, as `w` does on the timeline.
5. **The Map is a second layout of the board**: cards placed by how they relate, lines for
   written (solid) and derived (light) links. Typing keywords lights up the cards whose
   entries match, through the search index (ADR-0008), so it works with AI off; with AI on
   (M3 or later), matching by meaning may be added on top.
6. **When** (Mohamed): the format change and the board are M1 tasks (M1.15, M1.16), done
   before M1.14's end-to-end tests. The Map comes after the M1 gate, so daily use starts
   sooner; it is placed when M2 is planned.

## Format change (M1.15)

`importance` and `related` are new optional keys in `projects/<slug>.md`. As
docs/VAULT_FORMAT.md §11 requires, this is vault format 2 and project `v: 2`, with a
migration in `packages/core` (`ngz migrate`, backup first) and tests. The migration has
nothing to rewrite but the version: format 1 files are valid format 2 files. NGZ keeps
reading format 1.

## Alternatives rejected

- **Importance on entries too (a `!!` token):** more to type and filter, and it overlaps
  with the types.
- **A yes/no pin instead of levels:** no way to say "low".
- **Derived links only:** two projects can't be linked by hand. **Written only:** the map
  is empty until links are made.
- **A place token and places.yaml now:** a second format change and parser work before tags
  have been tried.
- **Sorting projects inside the timeline:** the timeline lists entries; one screen would do
  two jobs.
- **The Map in M1:** delays the M1 gate, when daily use starts.
