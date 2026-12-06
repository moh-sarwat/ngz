// The command palette (`Ctrl/Cmd+K`, docs/SPEC.md "UX & keyboard", ADR-0028 §4): a box over
// the page, built as the `g p` picker is. It lists the commands of the app and of the screen
// shown, then every project (archived ones last, marked), then "Search entries for …" once
// something is typed. Typing filters, ignoring case and diacritics; the arrows move; Enter
// runs and Esc closes, through the registry. A command runs as its keys would. However it
// closes, the cursor goes back where it was, unless the command put it somewhere.
import type { NgzErrorCode, ProjectListItem, ShortcutId } from "@ngz/contracts";
import { Fragment, useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "../api/client.js";
import { ErrorLine, errorCode } from "../error-line.js";
import { arrowStep } from "../lists/entry-panel.js";
import { ActionKeys } from "../shortcuts/cheat-sheet.js";
import { useShortcut, useShortcutRunner } from "../shortcuts/shortcuts.js";
import { type PaletteRow, paletteCommands, paletteRows } from "./palette-rows.js";

export function Palette({
  api,
  onProject,
  onNewProject,
  onSearch,
  onClose,
}: {
  api: ApiClient;
  /** A project was picked: show it. */
  onProject: (slug: string) => void;
  /** "New project": the picker's form. */
  onNewProject: () => void;
  /** "Search entries for …": the search screen with this text. */
  onSearch: (text: string) => void;
  /** Close the palette; a command chosen runs after. */
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const runner = useShortcutRunner();
  // Read once, as the palette opens: the palette's own keys are not commands. Every action
  // it lists stays handled while it is open (`g p` too, over the picker), so none is missed.
  const [commandIds] = useState(() => paletteCommands(runner.has));
  const [projects, setProjects] = useState<readonly ProjectListItem[]>([]);
  // The projects couldn't be read: said, with the code, rather than shown as none.
  const [failed, setFailed] = useState<NgzErrorCode>();
  const [typed, setTyped] = useState("");
  const [index, setIndex] = useState(0);
  // Where the cursor was, to put it back when the palette closes.
  const [before] = useState(() => document.activeElement);
  // On closing (Esc, Ctrl/Cmd+K again, or a command): if nothing took the cursor, it goes back.
  // The palette is out of the page by now, so a cursor that was in it is on the body.
  useEffect(
    () => () => {
      const now = document.activeElement;
      if (now !== null && now !== document.body) return;
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    },
    [before],
  );

  useEffect(() => {
    let live = true;
    const load = () =>
      api.call("project.list", { includeArchived: true }).then(
        (r) => {
          if (!live) return;
          setProjects(r.projects);
          setFailed(undefined);
        },
        (e: unknown) => {
          if (live) setFailed(errorCode(e));
        },
      );
    void load();
    const stop = api.on("vault.changed", () => void load());
    return () => {
      live = false;
      stop();
    };
  }, [api]);
  useEffect(() => input.current?.focus(), []);

  const commands = useMemo(
    () =>
      commandIds.map((id) => ({
        id,
        label: id === "project.new" ? t("project.picker.add") : t(`shortcuts.actions.${id}`),
      })),
    [commandIds, t],
  );
  const rows = useMemo(() => paletteRows(commands, projects, typed), [commands, projects, typed]);
  const chosenAt = Math.min(index, rows.length - 1);
  const chosen = rows[chosenAt];

  const close = onClose;
  const choose = (row: PaletteRow | undefined) => {
    if (row === undefined) return;
    onClose();
    if (row.kind === "project") onProject(row.project.slug);
    else if (row.kind === "search") onSearch(row.text);
    else if (row.id === "project.new") onNewProject();
    else runner.run(row.id);
  };
  useShortcut("entry.save", () => choose(chosen));
  useShortcut("input.leave", close);
  // Focus left the box's input (a click on the page): Esc still closes it.
  useShortcut("dialog.close", close);

  const rowId = (i: number) => `${listId}-${i}`;
  return (
    <div className="sheet-backdrop">
      <section
        className="sheet picker palette"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="sheet-header">
          <h2 id={titleId}>{t("palette.title")}</h2>
          <button type="button" onClick={close}>
            {t("palette.close")} <ActionKeys id="input.leave" />
          </button>
        </header>
        <input
          ref={input}
          className="entry-panel-input"
          role="combobox"
          aria-labelledby={titleId}
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={chosen === undefined ? undefined : rowId(chosenAt)}
          dir="auto"
          value={typed}
          maxLength={500}
          placeholder={t("palette.placeholder")}
          onChange={(e) => {
            setTyped(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            const step = arrowStep(e.key);
            if (step === undefined || rows.length === 0) return;
            e.preventDefault();
            setIndex((i) => (Math.min(i, rows.length - 1) + step + rows.length) % rows.length);
          }}
        />
        {failed === undefined ? null : (
          <>
            <p className="entry-panel-help">{t("palette.projectsFailed")}</p>
            <ErrorLine code={failed} />
          </>
        )}
        <div id={listId} role="listbox" className="entry-panel-options" aria-labelledby={titleId}>
          {rows.map((row, i) => (
            <Fragment key={rowKey(row)}>
              {i === 0 || rows[i - 1]?.kind !== row.kind ? <GroupHeading kind={row.kind} /> : null}
              {/* biome-ignore lint/a11y/useKeyWithClickEvents: the input above takes the keys. */}
              <div
                id={rowId(i)}
                role="option"
                tabIndex={-1}
                aria-selected={i === chosenAt}
                className="entry-panel-option picker-option"
                onClick={() => choose(row)}
              >
                <RowContent row={row} />
              </div>
            </Fragment>
          ))}
        </div>
        <p className="entry-panel-keys">
          {t("palette.run")} <ActionKeys id="entry.save" />
        </p>
      </section>
    </div>
  );
}

function rowKey(row: PaletteRow): string {
  if (row.kind === "command") return `c:${row.id}`;
  if (row.kind === "project") return `p:${row.project.slug}`;
  return "s";
}

/** "Commands" and "Projects" above their rows; the search row needs none. */
function GroupHeading({ kind }: { kind: PaletteRow["kind"] }) {
  const { t } = useTranslation();
  if (kind === "search") return null;
  return (
    <div role="presentation" className="palette-group">
      {t(kind === "command" ? "palette.commands" : "palette.projects")}
    </div>
  );
}

function RowContent({ row }: { row: PaletteRow }) {
  const { t } = useTranslation();
  if (row.kind === "search") {
    return (
      <>
        {t("palette.searchFor")} <bdi dir="auto">{row.text}</bdi>
      </>
    );
  }
  if (row.kind === "project") {
    const p = row.project;
    return (
      <>
        <bdi dir="auto">{p.name}</bdi> <bdi className="token" dir="ltr">{`#${p.slug}`}</bdi>
        <span className="picker-status" data-status={p.status}>
          {p.archived === true ? t("project.archived") : t(`project.status.${p.status}`)}
        </span>
      </>
    );
  }
  return (
    <>
      {row.label}{" "}
      <span className="palette-keys">
        <CommandKeys id={row.id} />
      </span>
    </>
  );
}

/** The command's own keys; "New project" is `g p` then `Alt+Enter` in the picker. */
function CommandKeys({ id }: { id: ShortcutId | "project.new" }) {
  const { t } = useTranslation();
  if (id !== "project.new") return <ActionKeys id={id} />;
  return (
    <>
      <ActionKeys id="go.project" />{" "}
      <span className="keys-then">{t("shortcuts.sheet.thenWord")}</span>{" "}
      <ActionKeys id="entry.createProject" />
    </>
  );
}
