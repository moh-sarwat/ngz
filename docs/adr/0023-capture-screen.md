# ADR-0023: The capture screen

- Status: accepted (Mohamed, 2026-12-05: questions answered at the start of M1.7)
- Date: 2026-12-05

## Context

M1.7 builds the capture screen, the home of the app: one input on top, today's entries
below (SPEC, "UX & keyboard"). The spec says chips appear live while typing, and that an
unknown name that looks like a new project triggers "Create project X?", but not how the
input should feel, when that question is asked, or which entry `↑` edits. On 2026-12-04
Mohamed suggested an input that reacts as he types, with keywords swelling into bubbles of
related topics.

## Decision

1. **The input reacts in a calm way** (Mohamed). As each token is recognised, a chip for it
   appears in a row under the input: project, type, people, date, due date, tags. A field
   the rules found rather than a token is shown as found, not typed. One line of hints sits
   under the chips, and the input's border turns dashed when something typed is not
   understood. That uses no new colour, since the spec keeps one accent and neutral greys.
   Nothing moves, and nothing delays typing or `Enter`. Related-topic
   suggestions come with ghost chips in M3. The bubbles are parked as a possible later
   experiment.
2. **Chips come from the main process** through a new call, `entry.preview`. It runs the
   same tokens and rules as a save, but saves nothing. The UI asks on every change and
   ignores answers that arrive after a newer one. `Enter` never waits for a preview.
3. **"Create project X?" is offered live, while typing** (Mohamed). It appears as soon as a
   `#name` matches no project and no project is set yet. A name that matches more than one
   project is ambiguous, not new, and gets no offer. `Alt+Enter` (`entry.createProject`,
   remappable) creates the project and then saves the line into it. The slug is filled in
   from the name as on the first-run screen (ADR-0022, decision 7). A name that gives no
   slug, such as an Arabic one, asks for the slug in place first. Plain `Enter` still saves
   at once, with `#name` left in the text, into the Inbox. Projects are never created
   without that key or click.
4. **`↑` in an empty input edits the newest entry in the vault** (Mohamed): the one with
   the latest `created`, whether it came from the app, quick capture or the CLI, so it works
   after a restart. Its text comes back with its tokens rebuilt. `Enter` saves over the same
   entry, keeping its id and `created`. `Esc` cancels and changes nothing. This lands in the
   second PR of the task (M1.7b).
5. **`Tab` and `Mod+Enter` save as `Enter` does** until the AI exists (M1 plan). `Shift+Enter`
   adds a new line. The whole text is the entry's body, and tokens are read on every line.

## Alternatives rejected

- **Bubbles and branches now:** a busy screen where Mohamed types all day, and with no AI
  yet the suggestions could come only from rules and history.
- **A tooltip for each shortcut pressed in the input:** more motion for little gain, since
  `?` lists every key.
- **"Create project X?" after saving:** the entry would be saved to the Inbox, then
  rewritten and moved when the project is made, which is two writes of one file for one line.
- **Parsing in the renderer:** the parser needs the vault's projects and types, and `ui`
  depends only on `contracts`. A call to the main process takes about a millisecond.
- **`↑` edits only what this window saved:** does nothing after a restart, and skips
  entries made by quick capture.

## Consequences

The bridge gains `entry.preview`; M1.7b adds the calls for today's entries and for editing
the newest entry. The registry gains `entry.createProject`, so `docs/SHORTCUTS.md` changes.
The project offer depends on the tokenizer telling an unknown name from an ambiguous one,
so a project or type token that matches more than one name is now marked `ambiguous`.

## Addendum: today's list and editing (M1.7b)

- Status: accepted (Mohamed, 2026-12-05: questions answered at the start of M1.7b)

1. **Today's list holds entries logged today or that happened today** (Mohamed), by local
   time on the computer. A line typed now with `^yesterday` shows, which confirms the save, and
   so does one logged last week with `^today`. It is grouped by project: the project with the
   newest logged entry first, the Inbox last, newest logged first in each group. An entry from
   another day shows its date beside the time. The list is read again on `vault.changed`, on
   `vault.switched`, and when the date changes.
2. **Saving an edit confirms every field** (Mohamed). The edited text shows every field as a
   token and a chip, so `Enter` sets `parse: {by: user, reviewed: true}`. Fields the rules found
   no longer wait for the Review queue (M3). Text saved as it was rebuilt changes nothing when
   the entry was already reviewed, or was written without `parse`. When it was not reviewed,
   only `parse` changes and `edited` is not set. `edited` is set only when a field or the body
   changes.
3. **How the text is rebuilt:** the body, then `#project !type @people ^when due: +tags` on
   its last line. People already `@mentioned` in the body are not repeated. `^` is written only
   when `occurred` is not `created`, with the clock time only when it differs from the time the
   entry was logged. Left as rebuilt, `^` keeps `occurred` to the second. Removed, `occurred`
   goes back to `created`. A system type (`status`, `resolution`) is not written and cannot be
   changed by an edit, since it comes with fields the capture input does not set.
4. **The edit saves over the same file.** The id, `created`, `source`, unknown keys and the file
   name stay. The name is cosmetic (VAULT_FORMAT §3), so no file is moved even when the type or
   date changes. The edit carries the hash read by `entry.latest`. A file changed on disk since
   then is not overwritten (`VAULT_FILE_CHANGED`), and the text stays in the input.
5. **`Esc` while editing cancels the edit**, through the existing `input.leave` action, as it
   cancels the slug question. No new key, and its label now says so. `Alt+Enter` while editing
   creates the project, then saves the edit into it.

New bridge calls: `entry.today`, `entry.latest`, `entry.update` (its path must be under
`entries/`). The index gains a `created_ms` column (index schema 5, rebuilt from the vault on
first open; the vault format is unchanged), and `EntrySummary` gains `created`.
