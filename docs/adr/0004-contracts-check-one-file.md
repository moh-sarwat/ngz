# ADR-0004: Contracts check one file at a time and keep what was written

- Status: proposed (M0.2; Mohamed to confirm in review)
- Date: 2026-12-02

## Context

`@ngz/contracts` turns `docs/VAULT_FORMAT.md` into zod schemas. The format says which values
are valid. It does not say where each check runs, how values are represented in memory, or
how a hand-edited file with an empty key is treated. These choices affect what becomes a
Problem and what survives a rewrite.

## Decision

1. **One file at a time.** The schemas check a single file's own content. Checks that need
   other files (an entry's `type` is in `types.yaml`, its `project` file exists, its handles
   are in `people.yaml`, `owner`/`due` are allowed by its type, a project's `slug` matches its
   file name, ids are unique) belong to core, which reports them as Problems (§10).
   Rules inside one file are enforced here: `status` only on, and required by, `status`
   entries; `resolves` required by `resolution` entries; system types not redefinable in
   `types.yaml`; unique type keys, type letters and people handles.
2. **Values stay as written.** Timestamps and dates stay strings, exactly as in the file
   (`2026-12-02T14:20:00+03:00`), not `Date` objects, so the writer's offset survives a round
   trip. `Z` and fractional seconds are accepted; a missing offset or missing seconds is not.
3. **Unknown keys are kept** at every level (`looseObject`). Key *order* is not the
   schemas' job: zod's output lists known keys first. The M0.3 writer must edit the parsed
   YAML document, not re-serialise the zod output.
4. **An empty optional key is absent.** `project:` with no value (YAML null) is treated as
   if the key were missing, instead of making the file a Problem. Empty required keys still fail.
5. **ngz.yaml needs only `format`.** Every other setting is optional; `resolveVaultConfig`
   fills gaps from `DEFAULT_VAULT_CONFIG` (the §8 example). Defaults are never written back.
6. **`label_ar` is required** in `types.yaml`, like `label`, because Arabic is first-class.
   `week_start` is one of the seven lowercase English day names.

## Alternatives rejected

- **Pass all vault files into one schema** to check cross-file rules in zod: couples every
  file read to every other, and core needs those results as Problems with reasons anyway.
- **Parse timestamps to `Date`**: loses the written offset, so a rewrite would change files.
- **Treat empty keys as errors**: strict, but Obsidian's properties panel leaves empty keys
  easily, and each one would lock the entry out of editing in NGZ.

## Consequences

Core (M0.3) carries the cross-file checks and the key-order-preserving writer. Code that
needs a real instant from a timestamp converts it at the point of use.
