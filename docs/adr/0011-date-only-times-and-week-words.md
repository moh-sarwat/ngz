# ADR-0011: The time of a date-only `^`, and what week words mean

- Status: accepted (Mohamed, 2026-12-03, during M0.6b)
- Date: 2026-12-03

## Context

`occurred` is a full timestamp (VAULT_FORMAT §2), but `^yesterday` and `^tue` say only a
day. Week words (`^last week`, `due:next week`, `الأسبوع القادم`) name a whole week, and
ROADMAP gives `week_start` to the dates stage without saying what it changes. Neither the
SPEC nor ADR-0010 answers these.

## Decision

1. **A date-only `^` takes the time it was typed.** Typed at 10:14 on Thursday,
   `^yesterday` is Wednesday 10:14. This matches "`occurred` defaults to `created`", and
   entries from one day stay in the order they were typed. A time said (`^yesterday 3pm`)
   is used as said.
2. **Week words read by direction.** `^last week` is the same weekday seven days back
   (`^next week` seven ahead, `^this week` today). `due:` a week is that week's last day,
   the day before `week_start`: with weeks from Sunday, `due:next week` on Thursday
   3 December is Saturday 12 December. This is the only place `week_start` changes a date.

## Alternatives rejected

- **Noon, or midnight, for a date-only `^`:** every date-only entry of a day would share one
  time, so their order would be lost; midnight would also sort them before everything else
  that day.
- **Week words as the week's first day:** `due:next week` would fall at the start of the
  week, earlier than people mean by it.
- **Week words as exactly seven days:** simple, but `due:next week` on a Thursday would be
  Thursday, not "by the end of next week", and `week_start` would play no part.

## Consequences

The dates stage returns a local date with a time only when one was said; the save step
fills in the time typed (`occurredTimestamp`). `due:` never takes a time: `due:thu 5pm` is
due Thursday and "5pm" stays in the text (ADR-0010 §1). No vault format change.
