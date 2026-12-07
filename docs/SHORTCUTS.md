# Keyboard shortcuts

<!-- Generated from packages/contracts/src/shortcuts.ts and the English UI strings.
     Do not edit by hand: run `pnpm test -u` to update it. -->

Every action in NGZ has a key. Press `?` in the app to see this list, in English or Arabic,
with any keys you changed.

- Keys are written as on an English keyboard and bound to the key's position, so they
  work the same with an Arabic layout active.
- `Mod` is Ctrl on Windows and Linux, and Cmd on macOS.
- Two keys with a space between them (`G P`) are pressed one after the other, within 800 ms.
- Keys for lists and screens work while you are not typing. Press `Esc` to leave the input.
- While you type in a text box, `Mod+Z` undoes your typing there; elsewhere it undoes
  NGZ's last action.

To change a key, put the action's id under `shortcuts:` in your vault's `ngz.yaml`
(see [VAULT_FORMAT.md](VAULT_FORMAT.md)):

```yaml
shortcuts:
  capture.quick: "Ctrl+Alt+Space"
```

## Anywhere in NGZ

| Action | Keys | Id |
| --- | --- | --- |
| Command palette | `Mod+K` | `palette.open` |
| Search | `/` | `search.open` |
| Show these shortcuts | `?` | `help.shortcuts` |
| Close a window like this one, or fold an open entry | `Esc` | `dialog.close` |
| Go to the input | `N` | `input.focus` |
| Go to Capture | `G C` | `go.capture` |
| Go to a project | `G P` | `go.project` |
| Go to Timeline | `G T` | `go.timeline` |
| Go to the Inbox | `G I` | `go.inbox` |
| Go to Problems | `G X` | `go.problems` |
| Switch between English and Arabic | `Mod+Shift+L` | `language.switch` |
| Undo | `Mod+Z` | `undo` |
| Turn Git backup on or off | `Mod+Shift+B` | `backup.toggle` |
| Quit NGZ | `Mod+Q` | `app.quit` |

## While typing an entry

| Action | Keys | Id |
| --- | --- | --- |
| Save, or choose the highlighted suggestion | `Enter` | `entry.save` |
| New line | `Shift+Enter` | `entry.newLine` |
| Choose the highlighted suggestion, or accept the suggested chips | `Tab` | `entry.acceptChips` |
| Save exactly as typed, without AI | `Mod+Enter` | `entry.saveAsTyped` |
| Create a project: the one named after #, or in the project list | `Alt+Enter` | `entry.createProject` |
| Edit your last entry (input empty) | `Up` | `entry.editLast` |
| Leave the input, cancel an edit, or hide suggestions | `Esc` | `input.leave` |

## In a list

| Action | Keys | Id |
| --- | --- | --- |
| Next item | `J` | `list.next` |
| Previous item | `K` | `list.previous` |
| Open the item | `Enter` | `list.open` |
| Edit | `E` | `list.edit` |
| Resolve an open loop | `X` | `list.resolve` |
| Change the type | `T` | `list.changeType` |
| Change the project | `P` | `list.changeProject` |
| Change the date | `D` | `list.changeDate` |
| Move to trash | `Del` | `list.trash` |

## On a project

| Action | Keys | Id |
| --- | --- | --- |
| Set the project's status | `S` | `project.setStatus` |
| Rename the project | `R` | `project.rename` |

## On the timeline

| Action | Keys | Id |
| --- | --- | --- |
| Switch between when it happened and when logged | `W` | `timeline.when` |
| Filter by #project, !type or @person | `F` | `timeline.filter` |
| Clear the filter | `Shift+F` | `timeline.clearFilter` |

## On Problems

| Action | Keys | Id |
| --- | --- | --- |
| Show the file in its folder | `O` | `problems.reveal` |

## When setting up NGZ

| Action | Keys | Id |
| --- | --- | --- |
| Open a vault | `Mod+O` | `vault.open` |
| Make a new vault | `Mod+N` | `vault.create` |
| Continue, or skip this step | `Mod+Shift+Enter` | `setup.continue` |

## From any app

| Action | Keys | Id |
| --- | --- | --- |
| Quick capture | `Ctrl+Alt+N` | `capture.quick` |
