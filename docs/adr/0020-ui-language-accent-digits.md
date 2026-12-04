# ADR-0020: UI language, accent colour and digits

- Status: accepted (Mohamed, 2026-12-04, at the start of M1.4)
- Date: 2026-12-04

## Context

M1.4 adds the UI's translations, theme and type. The spec says Arabic is first-class, the
UI's direction follows its language, and there is one accent colour. It does not say how
the language is chosen, which colour the accent is, or which digits the Arabic UI shows.

## Decision

1. **The UI language starts as the OS language, and a choice the user makes is saved.**
   Arabic when the OS's first preferred language is Arabic, English otherwise. The choice
   is saved in `settings.json` in the app's own settings folder (Electron's `userData`), not
   in the vault, so the vault format does not change. The order is: `NGZ_LANGUAGE` (`en` or
   `ar`, for tests and review), then the saved choice, then the OS. The main process works
   it out (`settings.get`); the page renders only once it is known, so it never flips.
   A "Switch language" command arrives with the shortcut registry (M1.5), which gives it
   a key.
2. **The settings file keeps keys it does not know**, so an older app never drops a
   setting a newer one wrote. It is replaced in one step (temp file, then rename). A file
   that cannot be read is treated as empty, and copied to `settings.json.broken` before
   the first save writes over it.
3. **The accent colour is teal green**, about `#0F766E` in the light theme and `#2DD4BF` in
   the dark one, adjusted in M1.4b until it meets WCAG AA contrast in both.
4. **The Arabic UI shows Western digits (0–9).** Numbers and dates are formatted with the
   locale `ar-u-nu-latn`. Typing Eastern Arabic digits still works everywhere (ADR-0010).

## Alternatives rejected

- **Always English first:** predictable, but an Arabic-language computer would open in
  English.
- **The language in `ngz.yaml`:** it would travel with the vault, but it is a vault format
  change (version bump, migration) for something that belongs to the computer.
- **Blue, indigo or amber accents:** blue looks like many other apps; amber reads as a
  warning; indigo was a close second.
- **Eastern Arabic digits (٠–٩):** traditional, but ids, versions and typed dates would look
  different between the two languages.

## Consequences

The bridge gains `settings.get` and `settings.set`. M1.6 stores the chosen vault in the same
settings file. Every UI string lives in `packages/ui/src/i18n/en.ts` and `ar.ts`; a key
missing in Arabic fails the typecheck. Error codes stay in English, isolated with `<bdi>`,
so they read correctly inside Arabic sentences and can be searched for.
