// The timeline (`g t`, docs/SPEC.md "UX & keyboard", ADR-0026): every entry in the vault
// under a heading per day, newest first, in the shared list (ADR-0024), so every list key
// works here. `w` switches between the day each entry happened and the day it was logged;
// the choice is kept while the app runs. Every row shows its #project, as the list mixes
// them. Read again whenever the vault changes.
import type { NgzErrorCode, TodayEntry, UiLanguage } from "@ngz/contracts";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "../api/client.js";
import { ErrorLine, errorCode } from "../error-line.js";
import { EntryList, type ListGroup } from "../lists/entry-list.js";
import { dateInWords } from "../lists/entry-panel.js";
import { ActionKeys } from "../shortcuts/cheat-sheet.js";
import { useShortcut } from "../shortcuts/shortcuts.js";

/** Which of an entry's two times orders the days: `occurred` or `created`. */
export type TimelineOrder = "happened" | "logged";

/** The time the rows are ordered and grouped by. */
const stampOf = (entry: TodayEntry, order: TimelineOrder) =>
  order === "happened" ? entry.occurred : entry.created;

/**
 * The days, newest first. `entries` come newest happened first; by when logged they are
 * ordered again: newest first, then the later id, then the path. A day is the date as
 * written in the entry, whatever the computer's time zone.
 */
export function timelineGroups(
  entries: readonly TodayEntry[],
  order: TimelineOrder,
  language: UiLanguage,
): ListGroup[] {
  const sorted =
    order === "happened"
      ? entries
      : [...entries].sort(
          (a, b) =>
            Date.parse(b.created) - Date.parse(a.created) ||
            (a.id < b.id ? 1 : a.id > b.id ? -1 : 0) ||
            (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
        );
  const groups: ListGroup[] = [];
  let day: ListGroup & { entries: TodayEntry[] } = { key: "", heading: "", entries: [] };
  for (const entry of sorted) {
    const date = stampOf(entry, order).slice(0, 10);
    if (day.key !== `day:${date}`) {
      day = { key: `day:${date}`, heading: dateInWords({ date }, language), entries: [] };
      groups.push(day);
    }
    day.entries.push(entry);
  }
  return groups;
}

export function TimelineScreen({
  api,
  order,
  onOrderChange,
  onEdit,
}: {
  api: ApiClient;
  order: TimelineOrder;
  onOrderChange: (order: TimelineOrder) => void;
  /** `e` on an entry: it opens in the capture input. */
  onEdit: (entry: TodayEntry) => void;
}) {
  const { t, i18n } = useTranslation();
  const language: UiLanguage = i18n.language === "ar" ? "ar" : "en";
  const titleId = useId();
  const listId = useId();
  const [entries, setEntries] = useState<TodayEntry[]>();
  const [error, setError] = useState<NgzErrorCode>();

  const load = useCallback(() => {
    api.call("timeline.view", {}).then(
      (v) => {
        setEntries(v.entries);
        setError(undefined);
      },
      (e: unknown) => setError(errorCode(e)),
    );
  }, [api]);
  useEffect(load, [load]);
  useEffect(() => api.on("vault.changed", load), [api, load]);

  const other: TimelineOrder = order === "happened" ? "logged" : "happened";
  useShortcut("timeline.when", () => onOrderChange(other));

  const groups = useMemo(
    () => (entries === undefined ? [] : timelineGroups(entries, order, language)),
    [entries, order, language],
  );

  if (error !== undefined) return <ErrorLine code={error} />;
  if (entries === undefined) return null;

  return (
    <section className="timeline" aria-labelledby={titleId}>
      <header className="timeline-heading">
        <h2 id={titleId}>{t("timeline.title")}</h2>
        {/* Both orders are visible; the one shown is pressed, and W switches. */}
        <fieldset className="timeline-order">
          <legend>{t("timeline.order")}</legend>
          {(["happened", "logged"] as const).map((o) => (
            <button
              key={o}
              type="button"
              aria-pressed={o === order}
              onClick={() => onOrderChange(o)}
            >
              {t(`timeline.${o}`)}
            </button>
          ))}
          <ActionKeys id="timeline.when" />
        </fieldset>
      </header>
      <h3 id={listId} className="visually-hidden">
        {t("timeline.list")}
      </h3>
      {entries.length === 0 ? (
        <p className="today-empty">{t("timeline.empty")}</p>
      ) : (
        <EntryList
          groups={groups}
          labelledBy={listId}
          whenShown={(entry) => stampOf(entry, order).slice(11, 16)}
          onEdit={onEdit}
          api={api}
          showProject
        />
      )}
    </section>
  );
}
