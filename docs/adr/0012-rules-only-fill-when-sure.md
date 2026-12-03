# ADR-0012: Rules fill a field only when they are sure

- Status: accepted (Mohamed, 2026-12-03, before M0.6c)
- Date: 2026-12-03

## Context

The rules stage (SPEC "Capture & parsing", step 2) reads the plain sentence: project names
and aliases ("exact, then fuzzy"), type keywords from `types.yaml`, and dates in the
sentence (ADR-0010 §6). The SPEC does not say what a fuzzy match may do with the AI off, what
happens when keywords of two types appear, which date phrases count, or whether people's
names count without `@`. With the AI off, whatever the rules set is what gets saved, so a
wrong guess files an entry in the wrong place without anyone noticing.

## Decision

The rules follow one principle: **when they are unsure, they leave the field empty.** An
empty project lands the entry in the Inbox (SPEC), where it is seen. A wrong one is hidden.

1. **Projects.** A project's slug, name or alias written as whole words in the sentence sets
   the project, folded as in search (ADR-0008), with the Arabic article and a joined
   و ف ب ل ك ignored ("بالدفع الجديد", "وأطلس"). Two different projects named, or an alias two
   projects share, set none. A word one letter off a name of five letters or more ("atlsa",
   "harbour") is only a **suggestion**: it is shown, never applied. A word one letter off
   two projects suggests neither.
2. **Types.** A type's `keywords` as whole words set the type. Keywords of two different
   types in one sentence ("decided to pause, blocked by legal") set none.
3. **Dates.** `occurred` is set only by clearly past phrases: "yesterday", "2 days ago",
   "a week ago", "last Tuesday", "last week", أمس، أول أمس، قبل يومين، الاثنين الماضي،
   الأسبوع الماضي, with a time if one follows. `due` is set only by a date after a cue word
   (by, before, due, until, till, بحلول، قبل، حتى، لغاية), and only on a type with a `due`
   field. A bare "Monday" or "28/11" stays text. Two different dates set none.
4. **People** come only from `@mentions`. A name without `@` is not matched: many Arabic
   names are ordinary words (أمل hope, نور light, سعيد happy).
5. **Merge.** A typed token always beats a rule (SPEC). Rules never cut words from the text.
   Each field records whether it came from tokens or rules, and `parse.by` is `rules` when
   the rules set any field. On a type with an `owner` field, the first person mentioned is
   the owner (SPEC).

## Alternatives rejected

- **Apply fuzzy matches, marked unreviewed:** fewer Inbox entries, but with the AI off a typo
  files an entry in the wrong project, where it is easy to miss.
- **No fuzzy matching:** simplest, but loses a useful hint for the user and the model.
- **First keyword, or types.yaml order, wins a clash:** always gives a type, sometimes the
  wrong one, and a wrong type changes open loops and project status.
- **Any date phrase, read by type** ("call Sara Thursday" → due Thursday): catches more,
  but a bare weekday is often neither when it happened nor a deadline.
- **Match people's names without `@`:** handy for English names, wrong too often in Arabic.

## Consequences

The pipeline returns every rule match with its place, including the ones not applied
(suggestions, clashing keywords, a deadline on a type without `due`), for the app's chips
(M1) and the eval's rules-only baseline (M2). Fewer fields are filled with the AI off; the
Inbox and the model (M3) pick up the rest. No vault format change.
