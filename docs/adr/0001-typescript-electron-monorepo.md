# ADR-0001: TypeScript end to end, Electron, pnpm monorepo

- Status: accepted
- Date: 2026-12-02

## Context

NGZ must run on Windows, macOS and Linux laptops, be maintainable by a community, and be
built almost entirely by Claude Code with one non-coding reviewer. It runs a local model
in-process and keeps a phone client possible later.

## Decision

- One language: TypeScript (strict) for core, CLI, UI and desktop shell.
- Desktop shell: Electron (electron-vite for dev, electron-builder for installers).
- pnpm workspaces monorepo: contracts, core, parser, ai, ui, desktop, cli, eval.
- The UI talks to the main process only through typed contracts (zod), so an HTTP adapter
  (Hono) can serve a phone web app later without UI changes.

## Alternatives rejected

- **Tauri**: smaller app, but adds Rust plus a Node sidecar for node-llama-cpp — two stacks.
  App size matters little next to a 2–4 GB model file.
- **Local web server + browser only**: simpler, but no global capture hotkey, no tray, and a
  rougher install for non-technical users.

## Consequences

Native modules (better-sqlite3, node-llama-cpp) must be rebuilt for Electron on all three
OSs, so CI builds on all three from M0.

## Pinned versions

Pinned exactly (`save-exact=true`) in M0.1 on 2026-12-02, each the current stable release that
day. Later tasks add the rest of the approved stack as they first use it, and record it here.

| Tool | Version | Where pinned |
| --- | --- | --- |
| Node.js | 24.23.0 | `.nvmrc` (CI); `engines: >=24.11` |
| pnpm | 12.25.1 | `packageManager` |
| TypeScript | 7.0.2 | root `devDependencies` |
| Biome | 2.6.9 | root `devDependencies` |
| Vitest | 5.1.2 | root `devDependencies` |
| Changesets CLI | 3.1.0 | root `devDependencies` |
| zod | 4.6.7 | `@ngz/contracts` `dependencies` (M0.2); `@ngz/ui` `dependencies` (M1.2) |
| yaml (eemeli) | 2.9.1 | `@ngz/contracts` `devDependencies`, tests only (M0.2) |
| fast-check | 4.11.0 | `@ngz/core` `devDependencies` (M0.3b) |
| better-sqlite3 | 13.2.0 (SQLite 3.54.1, prebuilt N-API binaries for all 3 OSs) | `@ngz/core` `dependencies` (M0.4) |
| @types/better-sqlite3 | 9.6.0 | `@ngz/core` `devDependencies`, types only (M0.4) |
| chrono-node | 2.10.3 (no dependencies of its own) | `@ngz/parser` `dependencies` (M0.6b) |
| ulid | 3.0.2 (no dependencies of its own) | `@ngz/parser` `dependencies` (moved from `@ngz/cli` in M1.3) |
| chokidar | 4.0.3 (v4 as approved; one dependency, readdirp) | `@ngz/core` `dependencies` (M1.3); bundled into the app and the CLI |
| Vite | 8.4.1 | `@ngz/cli` `devDependencies`, bundles the CLI (M0.7a, ADR-0013) |
| Electron | 45.6.0 (Node 24.23.0) | `@ngz/desktop` `devDependencies` (M1.1) |
| electron-vite | 6.0.0 | `@ngz/desktop` `devDependencies` (M1.1) |
| @vitejs/plugin-react | 6.3.1 | `@ngz/desktop` `devDependencies` (M1.1, ADR-0017) |
| Playwright (@playwright/test) | 1.65.2 | `@ngz/desktop` `devDependencies`, drives Electron only, no browsers downloaded (M1.1) |
| React, react-dom | 19.3.1 | `@ngz/ui` `dependencies` (M1.1) |
| @types/react, @types/react-dom | 19.3.3, 19.3.0 | `@ngz/ui` `devDependencies`, types only (M1.1, ADR-0017) |
| i18next | 27.2.10 (27.2.11 is inside the minimum release age; no network code, strings bundled) | `@ngz/ui` `dependencies` (M1.4a) |
| react-i18next | 18.0.3 | `@ngz/ui` `dependencies` (M1.4a, ADR-0017) |
| @testing-library/react | 16.3.3 | `@ngz/ui` `devDependencies` (M1.4a, ADR-0017) |
| @testing-library/dom | 10.4.2 | `@ngz/ui` `devDependencies`, required by @testing-library/react (M1.4a, approved by Mohamed) |
| jsdom | 31.0.1 | `@ngz/ui` `devDependencies`, the page for UI tests (M1.4a, ADR-0017) |
| @tanstack/react-virtual | 3.14.32 (one dependency, @tanstack/virtual-core 3.19.17) | `@ngz/ui` `dependencies`, long lists (M1.8a, ADR-0024) |
| IBM Plex Sans Arabic | 1.1.0 (`@ibm/plex-sans-arabic` on npm); Regular and SemiBold woff2 copied, not installed | `packages/ui/src/fonts/` with `OFL.txt` (M1.4b, ADR-0017) |
| @types/node | 24.19.4 | root `devDependencies` (approved by Mohamed in M0.1) |
| actions/checkout | v7.0.1 (`3d3c42e5aac5ba805825da76410c181273ba90b1`) | `.github/workflows/ci.yml` |
| pnpm/action-setup | v6.1.1 (`9bbca1e9dc2902adb87e8780fe5c98796985a62d`) | `.github/workflows/ci.yml` |
| actions/setup-node | v7.2.0 (`8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce`) | `.github/workflows/ci.yml` |

Notes on these choices:

- **Node 24, not 26.** Both are LTS. Electron 45.6.0 bundles Node 24.23.0 and `core` runs
  inside Electron, so CI tests on that version. Node 26 works locally.
- **TypeScript 7** is the native compiler. It has no JavaScript compiler API. If a later tool
  needs that API, add TypeScript 6.0.3 next to it for that tool only.
- **Source-only packages.** Workspace packages export `./src/index.ts` directly. `tsc -b` only
  type-checks, writing to git-ignored `dist/`. The CLI is bundled by Vite (ADR-0013); the app's
  build step arrives with electron-vite in M1.
- **Electron 45.6.0, not 45.6.1.** 45.6.1 came out on 2026-12-03, inside pnpm's minimum
  release age, so the policy refused it; no exception was added. Its install script (the
  binary download) is the only one allowed, in `allowBuilds` in `pnpm-workspace.yaml`.
  better-sqlite3 ships N-API binaries, so it loads in Electron without a rebuild.
- **GitHub Actions are pinned by commit SHA**, so a moved tag can't change what runs in CI.
- **Biome covers code and config only** (TypeScript, JSON). Markdown, YAML and
  `examples/vault/` are left as written: docs are authored prose, and vault files are
  format fixtures that must not be reformatted.
