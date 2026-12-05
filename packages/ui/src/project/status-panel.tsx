// The box `s` opens under the status line (ADR-0025 §3): first the five statuses, picked by
// number or with the arrows and Enter, then an optional note, as `x` asks for one. Left
// empty, the note is "Status: At risk" in the app's language. It saves a `status` entry.
import { type DerivedStatus, ProjectStatus } from "@ngz/contracts";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "../api/client.js";
import { arrowStep, Shell, useFocusOnOpen, useSave } from "../lists/entry-panel.js";
import { useShortcut } from "../shortcuts/shortcuts.js";

/** The five statuses, in the order the box lists them. */
const STATUSES = ProjectStatus.options;

export function StatusPanel({
  api,
  slug,
  current,
  close,
}: {
  api: ApiClient;
  slug: string;
  /** The status now, which the list starts on. */
  current: DerivedStatus;
  /** Closes the box: after a save, or on Esc. */
  close: () => void;
}) {
  const [picked, setPicked] = useState<ProjectStatus>();
  return picked === undefined ? (
    <StatusChoice current={current} onPick={setPicked} close={close} />
  ) : (
    <StatusNote api={api} slug={slug} status={picked} close={close} />
  );
}

/** The five statuses; `1`–`5` by physical key, so they work with an Arabic layout too. */
function StatusChoice({
  current,
  onPick,
  close,
}: {
  current: DerivedStatus;
  onPick: (status: ProjectStatus) => void;
  close: () => void;
}) {
  const { t } = useTranslation();
  const labelId = useId();
  const optionId = useId();
  const list = useFocusOnOpen<HTMLDivElement>();
  const [index, setIndex] = useState(() =>
    Math.max((STATUSES as readonly string[]).indexOf(current), 0),
  );
  useShortcut("list.open", () => {
    const status = STATUSES[index];
    if (status !== undefined) onPick(status);
  });
  useShortcut("dialog.close", close);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const step = arrowStep(e.key);
    if (step !== undefined) {
      e.preventDefault();
      setIndex((i) => (i + step + STATUSES.length) % STATUSES.length);
      return;
    }
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code)?.[1];
    if (digit !== undefined && !e.shiftKey) {
      e.preventDefault();
      const status = STATUSES[Number(digit) - 1];
      if (status !== undefined) onPick(status);
      return;
    }
    // Letters stay in the box: `j` or `s` here must not move the list or open this again.
    if (/^Key[A-Z]$/.test(e.code)) e.preventDefault();
  };

  return (
    <Shell
      labelId={labelId}
      label={t("project.setStatus.label")}
      save="list.open"
      cancel="dialog.close"
      error={undefined}
    >
      <p className="entry-panel-help">{t("project.setStatus.help")}</p>
      <div
        ref={list}
        role="listbox"
        tabIndex={0}
        className="entry-panel-options"
        aria-labelledby={labelId}
        aria-activedescendant={`${optionId}-${index}`}
        onKeyDown={onKeyDown}
      >
        {STATUSES.map((status, i) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the listbox above takes the keys.
          <div
            key={status}
            id={`${optionId}-${i}`}
            role="option"
            tabIndex={-1}
            aria-selected={i === index}
            className="entry-panel-option"
            onClick={() => onPick(status)}
          >
            <kbd dir="ltr">{i + 1}</kbd>{" "}
            <span className="project-status-value" data-status={status}>
              {t(`project.status.${status}`)}
            </span>
          </div>
        ))}
      </div>
    </Shell>
  );
}

/** The optional note; Enter saves the status entry. */
function StatusNote({
  api,
  slug,
  status,
  close,
}: {
  api: ApiClient;
  slug: string;
  status: ProjectStatus;
  close: () => void;
}) {
  const { t } = useTranslation();
  const labelId = useId();
  const input = useFocusOnOpen<HTMLInputElement>();
  const [text, setText] = useState("");
  const { error, run } = useSave(close);
  const name = t(`project.status.${status}`);
  const save = () => {
    const note = text.trim() || t("project.setStatus.fallback", { status: name });
    run(() => api.call("project.setStatus", { slug, status, text: note }));
  };
  useShortcut("entry.save", save);
  useShortcut("input.leave", close);
  return (
    <Shell
      labelId={labelId}
      label={t("project.setStatus.note", { status: name })}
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
        placeholder={t("project.setStatus.placeholder")}
        onChange={(e) => setText(e.target.value)}
      />
    </Shell>
  );
}
