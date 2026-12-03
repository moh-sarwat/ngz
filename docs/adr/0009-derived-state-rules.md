# ADR-0009: Derived state: loops when types.yaml is broken, and the fine print

- Status: accepted (Mohamed, 2026-12-03, before M0.5)
- Date: 2026-12-03

## Context

`docs/VAULT_FORMAT.md` §7 defines open loops, project status and the Inbox. Implementing
them (M0.5) raised questions it does not answer: which types are loops when `types.yaml`
can't be used, how to order two status entries at the same moment, and whether a loop can
be closed by an entry that happened before it (SPEC says "a later entry", §7 says "another
entry").

## Decision

1. **Broken or missing `types.yaml`: use the built-in types' loop flags** (blocker,
   objection, risk, action, waiting) until it is fixed. `types.yaml` is listed in Problems
   as before. The built-in list is `DEFAULT_TYPES` in contracts; `examples/vault/types.yaml`
   must equal it (a test checks), and `ngz init` (M0.7) writes it to new vaults.
2. **Any other entry closes a loop** by naming its id in `resolves`, whatever its type or
   date, as §7 (normative) says. SPEC's "later" describes the usual case, not a rule. An
   entry can't resolve itself (the schema already refuses it).
3. **Two files with one id** (ADR-0007) are both listed while open, and one `resolves`
   closes both.
4. **Status ties:** latest `occurred` wins; on a tie, the later `created`, then the larger
   id (a later ULID), then the path. A `status` entry for a project with no project file
   is kept (and flagged) but shows on no status card.
5. An entry whose type is not known is never a loop.

## Alternatives rejected

- **Show no open loops while `types.yaml` is broken:** strict, but a typo in one YAML file
  would make every open item vanish from status cards, which looks like data loss.
- **Remember the last good `types.yaml` in the index:** the index is disposable, so a
  rebuild would forget it and give a different answer from an incremental update.

## Consequences

While `types.yaml` is broken, a vault that changed which types are loops can briefly show
a few wrong items (for example `risk` listed when the user had turned it off). The
Problems list says why. No vault format change: everything here is computed in the index
(schema version 3).
