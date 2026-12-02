# Changesets

A changeset is a small Markdown file that says which packages a pull request changes and how
(patch, minor or major), with one line for the changelog. Add one with `pnpm changeset`.

All NGZ packages are private for now: changesets bump their versions and write changelogs,
but nothing is published to npm. Docs-only and tooling-only PRs don't need a changeset.
