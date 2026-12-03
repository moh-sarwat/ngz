# ADR-0010: Parser tokens and dates: what is kept, how far a date reads, which weekday

- Status: accepted (Mohamed, 2026-12-03, before M0.6)
- Date: 2026-12-03

## Context

SPEC "Capture & parsing" lists the inline tokens and says dates read day-first, but leaves
open how tokens behave at their edges: where `^yesterday 3pm` ends, which Tuesday `^tue`
means, what happens to an unknown `#name`, and whether a date written in the sentence
without a token sets a field. M0.6 needs answers before it is coded.

## Decision

1. **Nothing typed is lost.** A token leaves the text only when its value went into a field.
   An unknown `#name` or `!type`, an alias two projects share, and a second `#project`,
   `!type`, `^when` or `due:` stay in the text as typed, so the rules, the model or the user
   can still act on them. `@mentions` always stay (SPEC). `@name` that is a valid handle
   but not in `people.yaml` counts as a new person (VAULT_FORMAT §5).
2. **Tokens are whole words.** One starts the text or follows a space or opening
   punctuation, and is not run into letters or another sigil, so `omar@example.com`,
   `x.test/#atlas`, `C#`, `#atlas#harbor` and `` `#atlas` `` are text. `\#atlas` is text
   too, as in Markdown.
3. **Names match folded.** `#` matches a slug, the project name or an alias; `!` a type key,
   letter, `label` or `label_ar`; `@` a handle or a person's alias. Case and Arabic
   spelling are folded as in search (ADR-0008), and spaces, `_` and `-` are alike, so
   `#new-checkout` and `#الدفع_الجديد` find their aliases. A slug beats another project's
   alias.
4. **A date reads as far as it still makes sense** (M0.6b). `^yesterday 3pm met Sara`: the
   date is "yesterday 3pm", the text "met Sara". Words are added while they still read as a
   date.
5. **A weekday on its own:** `^tue` is the most recent Tuesday, today if today is Tuesday;
   `due:thu` is the next Thursday, today if today is Thursday. Things logged have happened;
   deadlines are ahead.
6. **Dates in the sentence fill fields** (M0.6c, rules stage). "met Sara yesterday" sets
   `occurred`; "send report by Thursday" sets `due` on types with a `due` field. The words
   stay in the text. A typed `^` or `due:` always wins. (Amended by ADR-0016: a typed `due:`
   counts only on a type with a `due` field; otherwise it stays in the text.)

## Alternatives rejected

- **Drop every token from the text:** tidy, but an unknown `#name` would vanish without a
  project to show for it.
- **One-word dates (`^yesterday-3pm`):** easier to predict, more to type, and unlike how
  people write.
- **The nearest weekday, before or after:** one rule for both tokens, but `^tue` on a
  Wednesday could land six days ahead.
- **Dates only from tokens:** never wrong, but leaves most dates to the model, which is
  optional (hard rule 4).

## Consequences

The tokens stage reports every token with its place and whether it was used, which the
app's chips (M1) and the eval's rules-only baseline (M2) both need. No vault format change.
