// Problems (`g x`, docs/VAULT_FORMAT.md §10, ADR-0028 §3): what `ngz doctor` prints, one row
// per file and reason. Each row says in plain words what is wrong, whether NGZ left the file
// out or still uses it, and the parser's own words, kept in English and left to right, so the
// file can be fixed by hand. NGZ never rewrites these files (hard rule 1). `j`/`k` move
// between rows and `o` (or the row's button) shows the file in its folder (ADR-0028
// addendum). Read again whenever the vault changes, so a fixed file leaves the list.
import { isUnusableFile, type NgzErrorCode, type Problem } from "@ngz/contracts";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "../api/client.js";
import { ErrorLine, errorCode } from "../error-line.js";
import { ActionKeys } from "../shortcuts/cheat-sheet.js";
import { useShortcut } from "../shortcuts/shortcuts.js";

/** One row's key: a file can have more than one reason. */
const rowKey = (p: Problem) => `${p.path}\n${p.code}`;

export function ProblemsScreen({ api }: { api: ApiClient }) {
  const { t } = useTranslation();
  const titleId = useId();
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const [problems, setProblems] = useState<Problem[]>();
  const [error, setError] = useState<NgzErrorCode>();
  const [revealError, setRevealError] = useState<NgzErrorCode>();

  const load = useCallback(() => {
    api.call("problems.list", {}).then(
      (v) => {
        setProblems(v.problems);
        setError(undefined);
      },
      (e: unknown) => setError(errorCode(e)),
    );
  }, [api]);
  useEffect(load, [load]);
  useEffect(() => api.on("vault.changed", load), [api, load]);

  // The row the keys act on, by path and code so it survives a reload; if it went away, the
  // one now at its place takes over.
  const [activeKey, setActiveKey] = useState<string>();
  const lastIndex = useRef(0);
  const rows = problems ?? [];
  let activeIndex = rows.findIndex((p) => rowKey(p) === activeKey);
  if (activeIndex < 0) activeIndex = Math.min(lastIndex.current, rows.length - 1);
  if (activeIndex >= 0) lastIndex.current = activeIndex;
  const active = activeIndex >= 0 ? rows[activeIndex] : undefined;

  const pendingFocus = useRef<string>(undefined);
  useLayoutEffect(() => {
    const key = pendingFocus.current;
    if (key === undefined) return;
    pendingFocus.current = undefined;
    listRef.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(key)}"]`)?.focus();
  });

  /** `j`/`k`: from outside the list, focus goes to the row the keys act on. */
  const move = (step: 1 | -1) => {
    if (rows.length === 0) return;
    const inside = listRef.current?.contains(document.activeElement) ?? false;
    const from = Math.max(activeIndex, 0);
    const to = inside ? Math.min(Math.max(from + step, 0), rows.length - 1) : from;
    const row = rows[to];
    if (row === undefined) return;
    setActiveKey(rowKey(row));
    pendingFocus.current = rowKey(row);
  };
  const any = rows.length > 0;
  useShortcut("list.next", () => move(1), any);
  useShortcut("list.previous", () => move(-1), any);

  const reveal = (problem: Problem) => {
    api.call("problems.reveal", { path: problem.path }).then(
      () => setRevealError(undefined),
      (e: unknown) => setRevealError(errorCode(e)),
    );
  };
  useShortcut(
    "problems.reveal",
    () => {
      if (active !== undefined) reveal(active);
    },
    active !== undefined,
  );

  if (error !== undefined) return <ErrorLine code={error} />;
  if (problems === undefined) return null;
  return (
    <section className="problems" aria-labelledby={titleId}>
      <header className="timeline-heading">
        <h2 id={titleId}>{t("problems.title")}</h2>
      </header>
      {problems.length === 0 ? (
        <p className="today-empty">{t("problems.empty")}</p>
      ) : (
        <>
          <p className="muted">{t("problems.help")}</p>
          {revealError === undefined ? null : <ErrorLine code={revealError} />}
          <h3 id={listId} className="visually-hidden">
            {t("problems.list")}
          </h3>
          <ul ref={listRef} className="problem-list" aria-labelledby={listId}>
            {problems.map((problem, i) => {
              const key = rowKey(problem);
              const isActive = i === activeIndex;
              return (
                // A click focuses the row, which makes it the one `o` acts on.
                <li
                  key={key}
                  data-row={key}
                  data-path={problem.path}
                  tabIndex={isActive ? 0 : -1}
                  className="problem-row"
                  data-active={isActive ? "true" : undefined}
                  onFocus={() => setActiveKey(key)}
                >
                  <bdi className="problem-path" dir="ltr">
                    {problem.path}
                  </bdi>
                  <p className="problem-reason">
                    {t(`problems.codes.${problem.code}`)}{" "}
                    <span className="muted">
                      {t(isUnusableFile(problem) ? "problems.unusable" : "problems.flagged")}
                    </span>
                  </p>
                  {problem.message === "" ? null : (
                    <p className="problem-detail muted">
                      {t("problems.detail")}{" "}
                      <bdi className="error-code" dir="ltr">
                        {problem.message}
                      </bdi>
                    </p>
                  )}
                  <button type="button" onClick={() => reveal(problem)}>
                    {t("problems.reveal")} <ActionKeys id="problems.reveal" />
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
