// The project screen (docs/SPEC.md "UX & keyboard", ADR-0025): the status card, then the
// project's timeline. The card's status line says the status, its note and when it was set,
// and counts the open loops by type. Next actions, the last decisions and the timeline's days
// are groups of one shared list, so `j`/`k` go through all of them and every list key works
// on every row (ADR-0025 §5). `s` sets the status (status-panel.tsx); `r` renames the
// project (project-form.tsx). Read again whenever the vault changes.
import type { ApiOutput, NgzErrorCode, TodayEntry, UiLanguage } from "@ngz/contracts";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "../api/client.js";
import { ErrorLine, errorCode } from "../error-line.js";
import { formatLocale } from "../i18n/i18n.js";
import { EntryList, type ListGroup } from "../lists/entry-list.js";
import { dateInWords, firstLine } from "../lists/entry-panel.js";
import { ActionKeys } from "../shortcuts/cheat-sheet.js";
import { useShortcut } from "../shortcuts/shortcuts.js";
import { ProjectForm } from "./project-form.js";
import { StatusPanel } from "./status-panel.js";

type View = ApiOutput<"project.view">;

function localDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The entry's own date as written, `YYYY-MM-DD`, whatever the computer's time zone. */
const dayOf = (entry: TodayEntry) => entry.occurred.slice(0, 10);

/** The list's groups: next actions, the last decisions, then one per day, newest first. */
export function projectGroups(
  view: View,
  headings: { readonly next: string; readonly decisions: string },
  language: UiLanguage,
): ListGroup[] {
  const groups: ListGroup[] = [];
  if (view.nextActions.length > 0) {
    groups.push({ key: "next", heading: headings.next, entries: view.nextActions });
  }
  if (view.decisions.length > 0) {
    groups.push({ key: "decisions", heading: headings.decisions, entries: view.decisions });
  }
  let day: ListGroup & { entries: TodayEntry[] } = { key: "", heading: "", entries: [] };
  for (const entry of view.timeline) {
    const date = dayOf(entry);
    if (day.key !== `day:${date}`) {
      day = { key: `day:${date}`, heading: dateInWords({ date }, language), entries: [] };
      groups.push(day);
    }
    day.entries.push(entry);
  }
  return groups;
}

export function ProjectScreen({
  api,
  slug,
  onEdit,
  onRenamed,
}: {
  api: ApiClient;
  slug: string;
  /** `e` on an entry: it opens in the capture input (ADR-0025 §7). */
  onEdit: (entry: TodayEntry) => void;
  /** The short name changed (`r`): show the project under its new one. */
  onRenamed: (slug: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const language: UiLanguage = i18n.language === "ar" ? "ar" : "en";
  const titleId = useId();
  const listId = useId();
  const [view, setView] = useState<View>();
  const [error, setError] = useState<NgzErrorCode>();
  const [today, setToday] = useState(() => localDate(new Date()));

  const load = useCallback(() => {
    setToday(localDate(new Date()));
    api.call("project.view", { slug }).then(
      (v) => {
        setView(v);
        setError(undefined);
      },
      (e: unknown) => {
        setView(undefined);
        setError(errorCode(e));
      },
    );
  }, [api, slug]);
  useEffect(load, [load]);
  useEffect(() => api.on("vault.changed", load), [api, load]);

  // `s` and `r`: a box under the status line or the name, one at a time. Focus goes back
  // where it was when the box closes.
  const [box, setBox] = useState<"status" | "rename">();
  const focusBefore = useRef<HTMLElement | null>(null);
  const openBox = (which: "status" | "rename") => {
    focusBefore.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setBox(which);
  };
  const closeBox = useCallback(() => {
    setBox(undefined);
    const before = focusBefore.current;
    focusBefore.current = null;
    if (before?.isConnected) before.focus();
  }, []);
  const settingStatus = box === "status";
  const renaming = box === "rename";
  useShortcut(
    "project.setStatus",
    () => openBox("status"),
    view !== undefined && box === undefined,
  );
  useShortcut("project.rename", () => openBox("rename"), view !== undefined && box === undefined);

  const groups = useMemo(
    () =>
      view === undefined
        ? []
        : projectGroups(
            view,
            { next: t("project.nextActions"), decisions: t("project.decisions") },
            language,
          ),
    [view, t, language],
  );

  if (error === "VAULT_FILE_NOT_FOUND") {
    return (
      <section className="project">
        <p role="status">{t("project.gone")}</p>
        <p>
          {t("project.pickAnother")} <ActionKeys id="go.project" />
        </p>
      </section>
    );
  }
  if (error !== undefined) return <ErrorLine code={error} />;
  if (view === undefined) return null;

  /** A row's date: the due date on next actions, the day on decisions, the time on the days. */
  const whenShown = (entry: TodayEntry, group: string) => {
    if (group === "next") {
      if (entry.due === undefined) return t("project.noDue");
      return entry.due < today
        ? t("project.overdue", { date: entry.due })
        : t("project.due", { date: entry.due });
    }
    if (group === "decisions") return `${dayOf(entry)} ${entry.occurred.slice(11, 16)}`;
    return entry.occurred.slice(11, 16);
  };

  const number = new Intl.NumberFormat(formatLocale(language));
  const label = (l: { label: string; labelAr: string }) =>
    language === "ar" ? l.labelAr : l.label;
  const { project, statusEntry } = view;

  return (
    <section className="project" aria-labelledby={titleId}>
      <header className="project-card">
        <div className="project-heading">
          <h2 id={titleId} className="project-title">
            <bdi dir="auto">{project.name}</bdi>{" "}
            <bdi className="token" dir="ltr">{`#${project.slug}`}</bdi>
            {project.archived ? (
              <span className="project-archived">{t("project.archived")}</span>
            ) : null}
          </h2>
          <button
            type="button"
            className="project-rename"
            aria-expanded={renaming}
            onClick={renaming ? closeBox : () => openBox("rename")}
          >
            {t("project.renameButton")} <ActionKeys id="project.rename" />
          </button>
        </div>
        {renaming ? (
          <ProjectForm
            mode="rename"
            api={api}
            project={project}
            entryCount={view.timeline.length}
            close={closeBox}
            onSaved={(r) => {
              if (r.project.slug !== slug) onRenamed(r.project.slug);
            }}
          />
        ) : null}
        <p className="project-status">
          <span className="project-status-value" data-status={view.status}>
            {t(`project.status.${view.status}`)}
          </span>
          {statusEntry === undefined ? null : (
            <>
              {" "}
              <span className="project-status-note" dir="auto">
                {firstLine(statusEntry.body)}
              </span>{" "}
              <span className="project-status-date">
                {t("project.statusSet", {
                  date: dateInWords({ date: dayOf(statusEntry) }, language),
                })}
              </span>
            </>
          )}{" "}
          <button
            type="button"
            className="project-set-status"
            aria-expanded={settingStatus}
            onClick={settingStatus ? closeBox : () => openBox("status")}
          >
            {t("project.setStatus.button")} <ActionKeys id="project.setStatus" />
          </button>
        </p>
        {settingStatus ? (
          <StatusPanel api={api} slug={project.slug} current={view.status} close={closeBox} />
        ) : null}
        <p className="project-loops">
          <span className="visually-hidden">{t("project.loops")}: </span>
          {view.loops.length === 0
            ? t("project.noLoops")
            : view.loops.map((l, i) => (
                <span key={l.type}>
                  {i > 0 ? " · " : null}
                  {label(l)} <bdi>{number.format(l.count)}</bdi>
                </span>
              ))}
        </p>
      </header>
      <h3 id={listId} className="visually-hidden">
        {t("project.list")}
      </h3>
      {view.timeline.length === 0 ? (
        <p className="today-empty">{t("project.empty")}</p>
      ) : (
        <EntryList
          groups={groups}
          labelledBy={listId}
          whenShown={whenShown}
          onEdit={onEdit}
          api={api}
        />
      )}
    </section>
  );
}
