// The Inbox (`g i`, docs/SPEC.md "AI pipeline", ADR-0028 §2): entries saved with no project,
// by the day they happened, newest first, in the shared list (ADR-0024), so every list key
// works here. `p` gives an entry a project, and it leaves the Inbox when the vault changes.
// Read again whenever the vault changes.
import type { NgzErrorCode, TodayEntry, UiLanguage } from "@ngz/contracts";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "../api/client.js";
import { ErrorLine, errorCode } from "../error-line.js";
import { EntryList } from "../lists/entry-list.js";
import { ActionKeys } from "../shortcuts/cheat-sheet.js";
import { timelineGroups } from "../timeline/timeline-screen.js";

export function InboxScreen({
  api,
  onEdit,
}: {
  api: ApiClient;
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
    api.call("inbox.view", {}).then(
      (v) => {
        setEntries(v.entries);
        setError(undefined);
      },
      (e: unknown) => setError(errorCode(e)),
    );
  }, [api]);
  useEffect(load, [load]);
  useEffect(() => api.on("vault.changed", load), [api, load]);

  const groups = useMemo(
    () => timelineGroups(entries ?? [], "happened", language),
    [entries, language],
  );

  if (error !== undefined) return <ErrorLine code={error} />;
  if (entries === undefined) return null;
  return (
    <section className="inbox" aria-labelledby={titleId}>
      <header className="timeline-heading">
        <h2 id={titleId}>{t("inbox.title")}</h2>
      </header>
      {entries.length === 0 ? (
        <p className="today-empty">{t("inbox.empty")}</p>
      ) : (
        <>
          <p className="muted">
            {t("inbox.help")} <ActionKeys id="list.changeProject" />
          </p>
          <h3 id={listId} className="visually-hidden">
            {t("inbox.list")}
          </h3>
          <EntryList
            groups={groups}
            labelledBy={listId}
            whenShown={(entry) => entry.occurred.slice(11, 16)}
            onEdit={onEdit}
            api={api}
          />
        </>
      )}
    </section>
  );
}
