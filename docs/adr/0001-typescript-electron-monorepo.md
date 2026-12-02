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

To be filled in M0.1.
