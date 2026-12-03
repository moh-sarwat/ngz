# Contributing to NGZ

Thanks for helping. NGZ is a local-first project log; start with the [README](README.md),
then the [spec](docs/SPEC.md) and the [vault format](docs/VAULT_FORMAT.md).

## Setup

You need Node.js 24.11 or newer (CI uses the version in `.nvmrc`) and pnpm (the version is
pinned in `package.json`; install it with `npm install -g pnpm`).

```
pnpm install
pnpm lint        # Biome: formatting and lint
pnpm typecheck   # TypeScript, all packages
pnpm test        # Vitest, all packages
pnpm perf        # timing checks (`*.perf.ts`), e.g. 10,000-entry reindex ≤ 15 s
pnpm format      # fix formatting automatically
```

All three checks run on Windows, macOS and Linux for every pull request.

## Rules that matter most

- **Never lose user data.** Vault files are never deleted (they move to `.trash/`), and files
  NGZ can't parse are never rewritten.
- **The vault format is a public API.** Changing it needs a format version bump, a migration,
  an ADR in `docs/adr/` and tests.
- **AI is optional.** Every feature must work with it switched off.
- **No network and no telemetry**, apart from the user-started model download and the opt-in
  update check.
- **Arabic is first-class.** UI text goes through i18next in English and Arabic; CSS uses
  logical properties only.
- **No new dependency** without a one-line reason in the pull request.

The full list is in [CLAUDE.md](CLAUDE.md).

## Pull requests

- One task per branch and per pull request, ideally under 400 changed lines.
- Tests ship with every change. Tests never touch a real vault; they use temporary folders.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/)
  (`feat(core): …`, `fix(parser): …`, `docs: …`).
- If your change affects a package's behaviour, add a changeset: `pnpm changeset`.
- Fill in the checklist in the pull request template.

## Sign your commits (DCO)

NGZ uses the [Developer Certificate of Origin](https://developercertificate.org/) instead of
a CLA. Signing off certifies that you wrote the change, or have the right to submit it, under
the project's license. Add the sign-off with `-s`:

```
git commit -s -m "fix(parser): accept Eastern Arabic numerals in due dates"
```

This adds a `Signed-off-by: Your Name <you@example.com>` line. CI rejects pull requests with
unsigned commits. To fix the latest commit, run `git commit --amend -s --no-edit`. To fix
several, run `git rebase --signoff main`.

## Code of conduct

Everyone taking part agrees to the [Code of Conduct](CODE_OF_CONDUCT.md).
