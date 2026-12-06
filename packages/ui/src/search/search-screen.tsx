// Search (`/`, docs/SPEC.md "UX & keyboard", ADR-0028): a box on top, and below it the
// entries whose text has every word typed, by the day they happened, newest first, in the
// shared list (ADR-0024), so every list key works on them. Arabic matches with or without the
// article, diacritics, tatweel or alef forms (ADR-0008); the index does the folding. Results
// follow as you type; `Enter` or `Esc` leaves the box for the list. The text is kept while the
// app runs, and the results are read again whenever the vault changes.
import type { ApiOutput, NgzErrorCode, TodayEntry, UiLanguage } from "@ngz/contracts";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "../api/client.js";
import { ErrorLine, errorCode } from "../error-line.js";
import { EntryList } from "../lists/entry-list.js";
import { ActionKeys } from "../shortcuts/cheat-sheet.js";
import { useShortcut } from "../shortcuts/shortcuts.js";
import { timelineGroups } from "../timeline/timeline-screen.js";

type Found = ApiOutput<"search.run">;

export function SearchScreen({
  api,
  query,
  onQueryChange,
  onEdit,
}: {
  api: ApiClient;
  /** The search box's text, kept by the app while it runs. */
  query: string;
  onQueryChange: (text: string) => void;
  /** `e` on an entry: it opens in the capture input. */
  onEdit: (entry: TodayEntry) => void;
}) {
  const { t, i18n } = useTranslation();
  const language: UiLanguage = i18n.language === "ar" ? "ar" : "en";
  const ids = useId();
  const input = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const [found, setFound] = useState<Found>();
  const [error, setError] = useState<NgzErrorCode>();

  // Only the answer to the latest query is shown, whatever order answers come back in.
  const latest = useRef(0);
  const run = useCallback(() => {
    const asked = ++latest.current;
    if (query.trim() === "") {
      setFound(undefined);
      setError(undefined);
      return;
    }
    api.call("search.run", { query: query.slice(0, 500) }).then(
      (v) => {
        if (asked !== latest.current) return;
        setFound(v);
        setError(undefined);
      },
      (e: unknown) => {
        if (asked === latest.current) setError(errorCode(e));
      },
    );
  }, [api, query]);
  useEffect(run, [run]);
  useEffect(() => api.on("vault.changed", run), [api, run]);

  const focus = useCallback(() => {
    const el = input.current;
    if (el === null) return;
    el.focus();
    el.select();
  }, []);
  // Arriving with `/` puts the cursor in the box, the text selected so typing replaces it.
  useEffect(focus, [focus]);
  useShortcut("search.open", focus);
  const leave = () => input.current?.blur();
  useShortcut("entry.save", leave, focused);
  useShortcut("input.leave", leave, focused);

  const groups = useMemo(
    () => timelineGroups(found?.entries ?? [], "happened", language),
    [found, language],
  );

  const inputId = `${ids}-query`;
  const listId = `${ids}-list`;
  return (
    <section className="search" aria-labelledby={`${ids}-title`}>
      <header className="timeline-heading">
        <h2 id={`${ids}-title`}>{t("search.title")}</h2>
      </header>
      <div className="timeline-filter">
        <div className="timeline-filter-row">
          <label htmlFor={inputId}>
            {t("search.label")} <ActionKeys id="search.open" />
          </label>
          <input
            id={inputId}
            ref={input}
            className="entry-panel-input"
            type="search"
            dir="auto"
            value={query}
            maxLength={500}
            placeholder={t("search.placeholder")}
            aria-describedby={`${ids}-count`}
            onChange={(e) => onQueryChange(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
          />
        </div>
        <p id={`${ids}-count`} className="timeline-filter-count" role="status">
          {found === undefined || found.total === 0
            ? null
            : found.total > found.entries.length
              ? t("search.capped", { shown: found.entries.length, total: found.total })
              : t("search.count", { n: found.total })}
        </p>
        {found !== undefined && found.unreadable > 0 ? (
          <p className="timeline-filter-notes">{t("search.unreadable", { n: found.unreadable })}</p>
        ) : null}
      </div>
      <h3 id={listId} className="visually-hidden">
        {t("search.list")}
      </h3>
      {error !== undefined ? (
        <ErrorLine code={error} />
      ) : query.trim() === "" ? (
        <p className="today-empty">{t("search.empty")}</p>
      ) : found === undefined ? null : found.entries.length === 0 ? (
        <p className="today-empty">{t("search.none")}</p>
      ) : (
        <EntryList
          groups={groups}
          labelledBy={listId}
          whenShown={(entry) => entry.occurred.slice(11, 16)}
          onEdit={onEdit}
          api={api}
          showProject
        />
      )}
    </section>
  );
}
