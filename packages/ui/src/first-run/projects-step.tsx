// The projects step, after a new vault is made (ADR-0022, decision 7): a few project names,
// each with its short name (slug) filled in and editable. A new empty row appears below the
// last one in use. Enter goes to the next row; Continue saves each project with
// `project.add`. Rows left empty are ignored, so Continue with none typed skips the step.
import type { NgzErrorCode } from "@ngz/contracts";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "../api/client.js";
import { ErrorLine, errorCode } from "../error-line.js";
import { ActionKeys } from "../shortcuts/cheat-sheet.js";
import { useShortcut } from "../shortcuts/shortcuts.js";
import { isSlug, suggestSlug } from "./slug.js";

interface Row {
  readonly key: number;
  readonly name: string;
  readonly slug: string;
  /** The user typed in the slug field, so it no longer follows the name. */
  readonly slugEdited: boolean;
  /** Saved to the vault; the row can no longer change. */
  readonly saved: boolean;
  readonly problem?: "slugMissing" | "slugRule" | "slugTwice" | { code: NgzErrorCode } | undefined;
}

const emptyRow = (key: number): Row => ({
  key,
  name: "",
  slug: "",
  slugEdited: false,
  saved: false,
});

const inUse = (r: Row) => r.name.trim() !== "" || r.slug.trim() !== "";

/** Always one empty row at the end to type the next project in. */
function withEmptyLast(rows: readonly Row[], nextKey: () => number): Row[] {
  const last = rows.at(-1);
  return last === undefined || inUse(last) ? [...rows, emptyRow(nextKey())] : [...rows];
}

/** Each row's problem before saving, or none. Saved rows keep their slugs in the count. */
function checkRows(rows: readonly Row[]): Row[] {
  const counts = new Map<string, number>();
  for (const r of rows) {
    if (inUse(r)) counts.set(r.slug.trim(), (counts.get(r.slug.trim()) ?? 0) + 1);
  }
  return rows.map((r): Row => {
    if (r.saved || !inUse(r)) return { ...r, problem: undefined };
    const slug = r.slug.trim();
    if (slug === "") return { ...r, problem: "slugMissing" };
    if (!isSlug(slug)) return { ...r, problem: "slugRule" };
    if ((counts.get(slug) ?? 0) > 1) return { ...r, problem: "slugTwice" };
    return { ...r, problem: undefined };
  });
}

export function ProjectsStep({
  api,
  onDone,
}: {
  api: ApiClient;
  /** The step is over; `firstSlug` is the first project saved, if any. */
  onDone: (firstSlug: string | undefined) => void;
}) {
  const { t } = useTranslation();
  const ids = useId();
  const keyCounter = useRef(1);
  const nextKey = () => keyCounter.current++;
  const [rows, setRows] = useState<Row[]>([emptyRow(0)]);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const list = useRef<HTMLOListElement>(null);
  // Keyboard first: the step opens with the cursor in the first name.
  useEffect(() => list.current?.querySelector<HTMLInputElement>("input")?.focus(), []);

  const change = (key: number, field: "name" | "slug", value: string) =>
    setRows((now) =>
      withEmptyLast(
        now.map((r) => {
          if (r.key !== key) return r;
          if (field === "slug") return { ...r, slug: value, slugEdited: true, problem: undefined };
          const slug = r.slugEdited ? r.slug : suggestSlug(value);
          return { ...r, name: value, slug, problem: undefined };
        }),
        nextKey,
      ),
    );

  /** Enter alone in a row moves to the next row's name; with Ctrl, Cmd, Alt or Shift it is not ours. */
  const onEnter = (event: KeyboardEvent<HTMLInputElement>, index: number) => {
    const plain = !(event.ctrlKey || event.metaKey || event.altKey || event.shiftKey);
    if (event.key !== "Enter" || !plain || event.nativeEvent.isComposing) return;
    event.preventDefault();
    const names = list.current?.querySelectorAll<HTMLInputElement>("input[data-field=name]");
    names?.[index + 1]?.focus();
  };

  const save = async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      let checked = checkRows(rows);
      setRows(checked);
      if (checked.some((r) => r.problem !== undefined)) return;
      for (const row of checked) {
        if (row.saved || !inUse(row)) continue;
        let done: Row;
        try {
          await api.call("project.add", {
            slug: row.slug.trim(),
            name: row.name.trim() || row.slug.trim(),
          });
          done = { ...row, saved: true };
        } catch (error) {
          done = { ...row, problem: { code: errorCode(error) } };
        }
        checked = checked.map((r) => (r.key === row.key ? done : r));
        setRows(checked);
      }
      if (checked.some((r) => r.problem !== undefined)) return;
      onDone(checked.find((r) => r.saved)?.slug.trim());
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  useShortcut("setup.continue", () => void save());

  const anyTyped = rows.some((r) => inUse(r) && !r.saved);
  const anySaved = rows.some((r) => r.saved);

  return (
    <section className="first-run" aria-labelledby={`${ids}-title`}>
      <h1 id={`${ids}-title`}>{t("firstRun.projects.title")}</h1>
      <p>{t("firstRun.projects.intro")}</p>
      <p className="muted">
        {t("firstRun.projects.tokenHint")} <code dir="ltr">#atlas-launch</code>
      </p>
      <ol className="project-rows" ref={list}>
        {rows.map((row, index) => {
          const nameId = `${ids}-name-${row.key}`;
          const slugId = `${ids}-slug-${row.key}`;
          const problemId = `${ids}-problem-${row.key}`;
          const problem = row.problem;
          return (
            <li key={row.key} className="project-row">
              <div className="field">
                <label htmlFor={nameId}>{t("firstRun.projects.name")}</label>
                <input
                  id={nameId}
                  data-field="name"
                  dir="auto"
                  value={row.name}
                  readOnly={row.saved || busy}
                  onChange={(e) => change(row.key, "name", e.target.value)}
                  onKeyDown={(e) => onEnter(e, index)}
                />
              </div>
              <div className="field">
                <label htmlFor={slugId}>{t("firstRun.projects.slug")}</label>
                <span className="slug-input" dir="ltr">
                  <span aria-hidden="true">#</span>
                  <input
                    id={slugId}
                    data-field="slug"
                    dir="ltr"
                    spellCheck={false}
                    autoCapitalize="off"
                    value={row.slug}
                    readOnly={row.saved || busy}
                    aria-invalid={problem !== undefined}
                    aria-describedby={problem === undefined ? undefined : problemId}
                    onChange={(e) => change(row.key, "slug", e.target.value)}
                    onKeyDown={(e) => onEnter(e, index)}
                  />
                </span>
              </div>
              {row.saved ? <span className="saved">{t("firstRun.projects.saved")}</span> : null}
              {problem === undefined ? null : typeof problem === "string" ? (
                <p id={problemId} className="error field-problem" role="alert">
                  {t(`firstRun.projects.${problem}`)}
                </p>
              ) : (
                <div id={problemId} className="field-problem">
                  <ErrorLine code={problem.code} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <p className="muted hint">{t("firstRun.projects.keysHint")}</p>
      <div className="actions">
        <button type="button" className="primary" disabled={busy} onClick={() => void save()}>
          {anyTyped || anySaved ? t("firstRun.projects.continue") : t("firstRun.projects.skip")}{" "}
          <ActionKeys id="setup.continue" />
        </button>
      </div>
    </section>
  );
}
