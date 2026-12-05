// The small box under a list entry that `x`, `t`, `p` and `d` open (ADR-0024 and its
// addendum). `x` asks how a loop was resolved; `t` lists the types, picked by letter or with
// the arrows; `p` lists the projects, filtered as you type; `d` reads a date as `^` and `due:`
// do and shows the date it found. Enter saves and Esc cancels, through the shortcut registry;
// the arrows and type letters move inside the box only.
import type {
  ApiOutput,
  EntryChange,
  NgzErrorCode,
  ProjectChoice,
  ReadDate,
  ShortcutId,
  UiLanguage,
} from "@ngz/contracts";
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "../api/client.js";
import { ErrorLine, errorCode } from "../error-line.js";
import { formatLocale } from "../i18n/i18n.js";
import { ActionKeys } from "../shortcuts/cheat-sheet.js";
import { useShortcut } from "../shortcuts/shortcuts.js";
import type { ListEntry } from "./entry-list.js";

export type PanelKind = "resolve" | "type" | "project" | "date";
export type Choices = ApiOutput<"entry.choices">;

interface PanelProps {
  readonly entry: ListEntry;
  readonly api: ApiClient;
  readonly choices: Choices;
  /** Closes the box: after a save, or on Esc. */
  readonly close: () => void;
}

/** The first line of the body, which is what a closed row shows. */
export function firstLine(body: string): string {
  return body.trim().split("\n", 1)[0] ?? "";
}

/** One save at a time; a failure is shown and the box stays open to try again. */
function useSave(close: () => void) {
  const [error, setError] = useState<NgzErrorCode>();
  const busy = useRef(false);
  const run = (call: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    setError(undefined);
    call().then(close, (e: unknown) => {
      busy.current = false;
      setError(errorCode(e));
    });
  };
  return { error, run };
}

function change(api: ApiClient, entry: ListEntry, c: EntryChange) {
  return () => api.call("entry.change", { path: entry.path, change: c });
}

/** Focus goes into the box when it opens. */
function useFocusOnOpen<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => ref.current?.focus(), []);
  return ref;
}

function Shell({
  labelId,
  label,
  save,
  cancel,
  error,
  children,
}: {
  labelId: string;
  label: string;
  save: ShortcutId;
  cancel: ShortcutId;
  error: NgzErrorCode | undefined;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="entry-panel">
      <p id={labelId} className="entry-panel-label">
        {label}
      </p>
      {children}
      <p className="entry-panel-keys">
        {t("list.panel.save")} <ActionKeys id={save} /> · {t("list.panel.cancel")}{" "}
        <ActionKeys id={cancel} />
      </p>
      {error === undefined ? null : <ErrorLine code={error} />}
    </div>
  );
}

/** `x`: an optional note; left empty, "Resolved: <first line>" in the app's language. */
function ResolvePanel({ entry, api, close }: PanelProps) {
  const { t } = useTranslation();
  const labelId = useId();
  const input = useFocusOnOpen<HTMLInputElement>();
  const [text, setText] = useState("");
  const { error, run } = useSave(close);
  const save = () => {
    const note = text.trim() || t("list.resolve.fallback", { line: firstLine(entry.body) });
    run(() => api.call("entry.resolve", { path: entry.path, text: note }));
  };
  useShortcut("entry.save", save);
  useShortcut("input.leave", close);
  return (
    <Shell
      labelId={labelId}
      label={t("list.resolve.label")}
      save="entry.save"
      cancel="input.leave"
      error={error}
    >
      <input
        ref={input}
        className="entry-panel-input"
        aria-labelledby={labelId}
        dir="auto"
        value={text}
        placeholder={t("list.resolve.placeholder")}
        onChange={(e) => setText(e.target.value)}
      />
    </Shell>
  );
}

/** Up and Down move through `count` options, wrapping round; anything else is left alone. */
function arrowStep(key: string): 1 | -1 | undefined {
  if (key === "ArrowDown") return 1;
  if (key === "ArrowUp") return -1;
  return undefined;
}

/** `t`: the types in types.yaml's order. A type's letter, by physical key, picks it at once. */
function TypePanel({ entry, api, choices, close }: PanelProps) {
  const { t, i18n } = useTranslation();
  const labelId = useId();
  const optionId = useId();
  const list = useFocusOnOpen<HTMLDivElement>();
  const { types } = choices;
  const [index, setIndex] = useState(() =>
    Math.max(
      types.findIndex((ty) => ty.key === entry.type),
      0,
    ),
  );
  const { error, run } = useSave(close);
  const pick = (key: string) => run(change(api, entry, { field: "type", type: key }));
  useShortcut("list.open", () => {
    const type = types[index];
    if (type !== undefined) pick(type.key);
  });
  useShortcut("dialog.close", close);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey || types.length === 0) return;
    const step = arrowStep(e.key);
    if (step !== undefined) {
      e.preventDefault();
      setIndex((i) => (i + step + types.length) % types.length);
      return;
    }
    // By physical key, so the letters work with an Arabic layout too (hard rule 8).
    const letter = /^Key([A-Z])$/.exec(e.code)?.[1]?.toLowerCase();
    if (letter === undefined || e.shiftKey) return;
    // Every letter stays in the box: `j` or `e` here must not move or edit the list.
    e.preventDefault();
    const type = types.find((ty) => ty.letter === letter);
    if (type !== undefined) pick(type.key);
  };

  return (
    <Shell
      labelId={labelId}
      label={t("list.changeType.label")}
      save="list.open"
      cancel="dialog.close"
      error={error}
    >
      <p className="entry-panel-help">{t("list.changeType.help")}</p>
      <div
        ref={list}
        role="listbox"
        tabIndex={0}
        className="entry-panel-options"
        aria-labelledby={labelId}
        aria-activedescendant={`${optionId}-${index}`}
        onKeyDown={onKeyDown}
      >
        {types.map((type, i) => (
          // The keys are handled by the list box; a click picks too.
          // biome-ignore lint/a11y/useKeyWithClickEvents: the listbox above takes the keys.
          <div
            key={type.key}
            id={`${optionId}-${i}`}
            role="option"
            tabIndex={-1}
            aria-selected={i === index}
            className="entry-panel-option"
            onClick={() => pick(type.key)}
          >
            <kbd dir="ltr">{type.letter}</kbd> {i18n.language === "ar" ? type.labelAr : type.label}
          </div>
        ))}
      </div>
    </Shell>
  );
}

/** Letters folded for matching: case and marks (accents, Arabic diacritics) ignored. */
function fold(text: string): string {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

/** `p`: "No project (Inbox)" first, then the open projects, filtered by name or slug. */
function ProjectPanel({ entry, api, choices, close }: PanelProps) {
  const { t } = useTranslation();
  const labelId = useId();
  const listId = useId();
  const input = useFocusOnOpen<HTMLInputElement>();
  const [filter, setFilter] = useState("");
  const options = useMemo(() => {
    const inbox: { slug: null; name: string } = {
      slug: null,
      name: t("list.changeProject.inbox"),
    };
    const all: Array<ProjectChoice | typeof inbox> = [inbox, ...choices.projects];
    const f = fold(filter.trim().replace(/^#/u, ""));
    return f === ""
      ? all
      : all.filter((o) => fold(o.name).includes(f) || o.slug?.includes(f) === true);
  }, [choices.projects, filter, t]);
  const [index, setIndex] = useState(() =>
    Math.max(
      options.findIndex((o) => (o.slug ?? undefined) === entry.project),
      0,
    ),
  );
  const { error, run } = useSave(close);
  useShortcut("entry.save", () => {
    const option = options[index];
    if (option !== undefined) run(change(api, entry, { field: "project", project: option.slug }));
  });
  useShortcut("input.leave", close);

  return (
    <Shell
      labelId={labelId}
      label={t("list.changeProject.label")}
      save="entry.save"
      cancel="input.leave"
      error={error}
    >
      <input
        ref={input}
        className="entry-panel-input"
        role="combobox"
        aria-labelledby={labelId}
        aria-expanded="true"
        aria-controls={listId}
        aria-activedescendant={options.length > 0 ? `${listId}-${index}` : undefined}
        dir="auto"
        value={filter}
        onChange={(e) => {
          setFilter(e.target.value);
          setIndex(0);
        }}
        onKeyDown={(e) => {
          const step = arrowStep(e.key);
          if (step === undefined || options.length === 0) return;
          // Kept from the capture input, where Up edits the newest entry.
          e.preventDefault();
          setIndex((i) => (i + step + options.length) % options.length);
        }}
      />
      {options.length === 0 ? (
        <p className="entry-panel-help">{t("list.changeProject.none")}</p>
      ) : (
        <div id={listId} role="listbox" className="entry-panel-options" aria-labelledby={labelId}>
          {options.map((o, i) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the input above takes the keys.
            <div
              key={o.slug ?? ""}
              id={`${listId}-${i}`}
              role="option"
              tabIndex={-1}
              aria-selected={i === index}
              className="entry-panel-option"
              onClick={() => run(change(api, entry, { field: "project", project: o.slug }))}
            >
              <bdi dir="auto">{o.name}</bdi>
              {o.slug === null ? null : (
                <>
                  {" "}
                  <bdi className="token" dir="ltr">{`#${o.slug}`}</bdi>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </Shell>
  );
}

/** A read date in words, in the app's language: "Friday, 11 December 2026 15:00". */
export function dateInWords(date: ReadDate, language: UiLanguage): string {
  const [y = 0, m = 1, d = 1] = date.date.split("-").map(Number);
  const day = new Intl.DateTimeFormat(formatLocale(language), {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(y, m - 1, d));
  return date.time === undefined ? day : `${day} ${date.time}`;
}

/** `d`: the due date on a type that has one, else when it happened (ADR-0024 §7). */
function DatePanel({ entry, api, choices, close }: PanelProps) {
  const { t, i18n } = useTranslation();
  const labelId = useId();
  const input = useFocusOnOpen<HTMLInputElement>();
  const due = choices.types.find((ty) => ty.key === entry.type)?.due ?? false;
  const direction = due ? "future" : "past";
  const [text, setText] = useState("");
  const [read, setRead] = useState<{ text: string; date: ReadDate | undefined }>();
  const [message, setMessage] = useState<"empty" | "unreadable">();
  const latest = useRef("");
  const { error, run } = useSave(close);

  const onChange = (value: string) => {
    setText(value);
    setMessage(undefined);
    latest.current = value;
    api.call("entry.readDate", { text: value, direction }).then(
      (r) => {
        if (latest.current === value) setRead({ text: value, date: r.date });
      },
      (e: unknown) => console.error(e),
    );
  };

  const save = () => {
    if (text.trim() === "") {
      if (due) run(change(api, entry, { field: "due", due: null }));
      else setMessage("empty");
      return;
    }
    // Read again as it is saved, so the date is the one for this moment.
    run(async () => {
      const r = await api.call("entry.readDate", { text, direction });
      if (r.date === undefined) {
        setMessage("unreadable");
        throw new Error("unreadable date");
      }
      const c: EntryChange = due
        ? { field: "due", due: r.date.date }
        : { field: "occurred", when: r.date };
      return change(api, entry, c)();
    });
  };
  useShortcut("entry.save", save);
  useShortcut("input.leave", close);

  const shown = read !== undefined && read.text === text ? read : undefined;
  let readout: ReactNode = null;
  if (message !== undefined) readout = t(`list.changeDate.${message}`);
  else if (shown?.date !== undefined)
    readout = <bdi>{dateInWords(shown.date, i18n.language === "ar" ? "ar" : "en")}</bdi>;
  else if (shown !== undefined && text.trim() !== "") readout = t("list.changeDate.unreadable");
  else if (text.trim() === "" && due) readout = t("list.changeDate.clearsDue");

  return (
    <Shell
      labelId={labelId}
      label={t(due ? "list.changeDate.due" : "list.changeDate.occurred")}
      save="entry.save"
      cancel="input.leave"
      error={message === undefined ? error : undefined}
    >
      <input
        ref={input}
        className="entry-panel-input"
        aria-labelledby={labelId}
        aria-describedby={`${labelId}-read`}
        dir="auto"
        value={text}
        placeholder={t("list.changeDate.placeholder")}
        onChange={(e) => onChange(e.target.value)}
      />
      <p id={`${labelId}-read`} className="entry-panel-read" aria-live="polite">
        {readout}
      </p>
    </Shell>
  );
}

export function EntryPanel({ kind, ...props }: PanelProps & { kind: PanelKind }) {
  switch (kind) {
    case "resolve":
      return <ResolvePanel {...props} />;
    case "type":
      return <TypePanel {...props} />;
    case "project":
      return <ProjectPanel {...props} />;
    case "date":
      return <DatePanel {...props} />;
  }
}
