// Today's entries under the capture input, grouped by project (docs/SPEC.md "UX & keyboard",
// ADR-0023 addendum): those logged today and those that happened today. Read again whenever
// the vault changes, by the app or another program, and at midnight.
import type { TodayEntry, TodayGroup } from "@ngz/contracts";
import { useCallback, useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "../api/client.js";

/** The time as written in the entry, `HH:MM`; the date too when it is another day. */
function whenShown(entry: TodayEntry, today: string): string {
  const date = entry.occurred.slice(0, 10);
  const time = entry.occurred.slice(11, 16);
  return date === today ? time : `${date} ${time}`;
}

function localDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The first line of the body, which is what a list shows. */
function firstLine(body: string): string {
  return body.trim().split("\n", 1)[0] ?? "";
}

export function TodayList({
  api,
  editingPath,
}: {
  api: ApiClient;
  /** The entry open in the input, marked in the list. */
  editingPath?: string | undefined;
}) {
  const { t, i18n } = useTranslation();
  const titleId = useId();
  const [groups, setGroups] = useState<readonly TodayGroup[]>();
  const [today, setToday] = useState(() => localDate(new Date()));

  const load = useCallback(() => {
    setToday(localDate(new Date()));
    api.call("entry.today", {}).then(
      (r) => setGroups(r.groups),
      (e: unknown) => console.error(e),
    );
  }, [api]);

  useEffect(load, [load]);
  useEffect(() => api.on("vault.changed", load), [api, load]);
  useEffect(() => api.on("vault.switched", load), [api, load]);
  // A new day starts a new list. Checked each minute, so a computer waking from sleep
  // catches up too.
  useEffect(() => {
    const timer = setInterval(() => {
      if (localDate(new Date()) !== today) load();
    }, 60_000);
    return () => clearInterval(timer);
  }, [load, today]);

  if (groups === undefined) return null;
  return (
    <section className="today" aria-labelledby={titleId}>
      <h3 id={titleId} className="today-title">
        {t("capture.today.title")}
      </h3>
      {groups.length === 0 ? <p className="today-empty">{t("capture.today.empty")}</p> : null}
      {groups.map((group) => (
        <section
          key={group.project?.slug ?? ""}
          className="today-group"
          aria-label={group.project?.name ?? t("capture.today.inbox")}
        >
          <h4 className="today-project">
            {group.project === undefined ? (
              t("capture.today.inbox")
            ) : (
              <>
                <bdi dir="auto">{group.project.name}</bdi>{" "}
                <bdi className="token" dir="ltr">{`#${group.project.slug}`}</bdi>
              </>
            )}
          </h4>
          <ul className="today-entries">
            {group.entries.map((entry) => {
              const editing = entry.path === editingPath;
              const label =
                i18n.language === "ar" ? entry.typeLabel.labelAr : entry.typeLabel.label;
              return (
                <li
                  key={entry.path}
                  className="today-entry"
                  aria-current={editing ? "true" : undefined}
                >
                  <span className="today-type">{label}</span>
                  <span className="today-body" dir="auto">
                    {firstLine(entry.body)}
                  </span>
                  <time className="today-time" dir="ltr" dateTime={entry.occurred}>
                    {whenShown(entry, today)}
                  </time>
                  {editing ? (
                    <span className="visually-hidden">{t("capture.today.editing")}</span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </section>
  );
}
