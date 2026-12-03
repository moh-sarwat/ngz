# ADR-0016: A typed `due:` is used only on a type that has a due date

- Status: accepted (Mohamed, 2026-12-03, at the M0 gate review). Amends ADR-0010 §6.
- Date: 2026-12-03

## Context

The M0 gate demo ran `ngz add '#atlas !u kickoff done due:friday'`. It saved an `update`
with `due: 2026-12-04`, and `ngz doctor` at once flagged the file NGZ had just written:
`FIELD_NOT_ALLOWED: due: type "update" does not use due`. VAULT_FORMAT allows `due` only on
types whose `fields` include it (`action` and `waiting` by default). ADR-0010 §6 said "a typed
`^` or `due:` always wins", and the parser applied that to the type check too. A line with
`due:` and no type had the same problem: the CLI saves it as a `note`, which has no due date.

## Decision

1. **A typed `due:` sets `due` only when the entry's type has a `due` field.** The type is
   the typed `!type`, else the one the rules found from a keyword (ADR-0012).
2. **Otherwise the token is not used, and stays in the text as typed**, as ADR-0010 §1 already
   does for an unknown `!type`. This includes a line with no type yet: if the model (M3)
   or the user later picks `action`, the words are still there.
3. **`ngz add` says why**, and names the types that have a due date, e.g.
   `due:friday stays in the text: update has no due date, use !a (action) or !w (waiting)`.
4. Among types that do have a due date, a typed `due:` still beats a date in the sentence
   (ADR-0010 §6 is unchanged there).

## Alternatives rejected

- **A `due:` with no type makes the line an action.** Catches more, but guesses a type from
  a date. ADR-0012 fills a field only when the rules are sure.
- **Refuse to save the line.** Keeps files clean, but saving must never wait (hard rule 3).
