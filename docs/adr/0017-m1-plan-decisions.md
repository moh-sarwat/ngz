# ADR-0017: M1 plan decisions

- Status: accepted (Mohamed, 2026-12-03, at M1 planning)
- Date: 2026-12-03

## Context

M1 builds the desktop app without AI. Breaking it down raised four questions the spec and
earlier ADRs leave open, including the Git backup that ADR-0006 left for this plan.

## Decision

1. **Git backup is in M1 (task M1.13) and uses the user's own `git`.** No new dependency.
   It is off by default. If `git` is not installed, the setting says so and stays off.
   Commits run in the background after saves, grouped over a short wait, and never sit in
   the ≤ 50 ms save path. A failed commit is shown to the user; saving carries on.
2. **Helper packages approved for the React app:** react-i18next, @vitejs/plugin-react,
   @testing-library/react, jsdom, @types/react and @types/react-dom. Each is pinned exactly
   in ADR-0001 by the task that first uses it.
3. **Bundled Arabic font: IBM Plex Sans Arabic.** The woff2 files and their SIL Open Font
   License are copied into the repo; no font package.
4. **`pnpm app` arrives in M1 (task M1.14):** an unpacked build for the current OS
   (electron-builder `--dir`) that starts without a terminal, for the week of daily use.
   Real installers stay in M5.

## Alternatives rejected

- **isomorphic-git:** works without `git` installed, but adds a second Git implementation
  with write access to the vault.
- **Git backup deferred to M4:** a smaller M1, but no backup during the first weeks of real
  data.
- **Noto Sans Arabic:** wider character coverage, but a rounder look that pairs less well
  with the system Latin fonts at small sizes.
- **No testing-library or jsdom:** UI tested only through Playwright, which is slower and
  gives less precise failures.
- **Daily use through `pnpm dev`:** no build step, but a terminal must stay open and start-up
  is slower.

## Consequences

The M1 task list in `docs/ROADMAP.md` includes M1.13 and M1.14. Git backup needs a working
`git` on the machine; its tests skip when `git` is absent. `pnpm app` uses electron-builder
early, so ADR-0001 records its version in M1.14 rather than M5.
