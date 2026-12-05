// An entry opened in place in a list (ADR-0024): all of its text, then every field it has.
// Values are shown as written in the file; tokens (#slug, @handle, +tag) left to right.
import { useTranslation } from "react-i18next";
import type { ListEntry } from "./entry-list.js";

/** `2026-12-02T14:20:00+03:00` → `2026-12-02 14:20`, the clock time as written. */
export function stamp(timestamp: string): string {
  return `${timestamp.slice(0, 10)} ${timestamp.slice(11, 16)}`;
}

export function EntryDetails({ entry, typeLabel }: { entry: ListEntry; typeLabel: string }) {
  const { t } = useTranslation();
  const fields: Array<[label: string, value: string, token: boolean]> = [
    [t("list.details.type"), typeLabel, false],
    [
      t("list.details.project"),
      entry.project === undefined ? t("list.details.inbox") : `#${entry.project}`,
      entry.project !== undefined,
    ],
    [t("list.details.occurred"), stamp(entry.occurred), true],
    [t("list.details.created"), stamp(entry.created), true],
  ];
  if (entry.due !== undefined) fields.push([t("list.details.due"), entry.due, true]);
  if (entry.owner !== undefined) fields.push([t("list.details.owner"), `@${entry.owner}`, true]);
  if (entry.people.length > 0) {
    fields.push([t("list.details.people"), entry.people.map((p) => `@${p}`).join(" "), true]);
  }
  if (entry.tags.length > 0) {
    fields.push([t("list.details.tags"), entry.tags.map((tag) => `+${tag}`).join(" "), true]);
  }
  return (
    <div className="entry-details">
      <p className="entry-details-body" dir="auto">
        {entry.body.trim()}
      </p>
      <dl className="entry-details-fields">
        {fields.map(([label, value, token]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{token ? <bdi dir="ltr">{value}</bdi> : value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
