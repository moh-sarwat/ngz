// The `g p` picker (ADR-0025 §1): a box over the page listing the projects not archived, the
// one with the newest logged entry first. Typing filters by name, slug or alias, ignoring case
// and diacritics. The arrows move; Enter opens and Esc closes, through the registry, as in
// the boxes under list entries.
import type { ProjectListItem } from "@ngz/contracts";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "../api/client.js";
import { arrowStep } from "../lists/entry-panel.js";
import { ActionKeys } from "../shortcuts/cheat-sheet.js";
import { useShortcut } from "../shortcuts/shortcuts.js";
import { fold } from "../text-fold.js";

/** Projects whose name, slug or an alias holds the filter; all of them for an empty one. */
export function filterProjects(
  projects: readonly ProjectListItem[],
  filter: string,
): ProjectListItem[] {
  const f = fold(filter.trim().replace(/^#/u, ""));
  if (f === "") return [...projects];
  return projects.filter(
    (p) => p.slug.includes(f) || [p.name, ...p.aliases].some((name) => fold(name).includes(f)),
  );
}

export function ProjectPicker({
  api,
  onPick,
  onClose,
}: {
  api: ApiClient;
  onPick: (slug: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [projects, setProjects] = useState<readonly ProjectListItem[]>();
  const [filter, setFilter] = useState("");
  const [index, setIndex] = useState(0);

  useEffect(() => {
    let live = true;
    const load = () =>
      api.call("project.list", {}).then(
        (r) => {
          if (live) setProjects(r.projects);
        },
        (e: unknown) => console.error(e),
      );
    void load();
    const stop = api.on("vault.changed", () => void load());
    return () => {
      live = false;
      stop();
    };
  }, [api]);
  useEffect(() => input.current?.focus(), []);

  const shown = useMemo(() => filterProjects(projects ?? [], filter), [projects, filter]);
  const chosen = shown[Math.min(index, shown.length - 1)];

  const pick = () => {
    if (chosen !== undefined) onPick(chosen.slug);
  };
  useShortcut("entry.save", pick);
  useShortcut("input.leave", onClose);
  // Focus left the box's input (a click on the page): Esc still closes it.
  useShortcut("dialog.close", onClose);

  return (
    <div className="sheet-backdrop">
      <section className="sheet picker" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="sheet-header">
          <h2 id={titleId}>{t("project.picker.title")}</h2>
          <button type="button" onClick={onClose}>
            {t("project.picker.close")} <ActionKeys id="input.leave" />
          </button>
        </header>
        <input
          ref={input}
          className="entry-panel-input"
          role="combobox"
          aria-labelledby={titleId}
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={chosen === undefined ? undefined : `${listId}-${chosen.slug}`}
          dir="auto"
          value={filter}
          placeholder={t("project.picker.placeholder")}
          onChange={(e) => {
            setFilter(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            const step = arrowStep(e.key);
            if (step === undefined || shown.length === 0) return;
            e.preventDefault();
            setIndex((i) => (Math.min(i, shown.length - 1) + step + shown.length) % shown.length);
          }}
        />
        {projects === undefined ? null : projects.length === 0 ? (
          <p className="entry-panel-help">{t("project.picker.empty")}</p>
        ) : shown.length === 0 ? (
          <p className="entry-panel-help">{t("project.picker.none")}</p>
        ) : (
          <div id={listId} role="listbox" className="entry-panel-options" aria-labelledby={titleId}>
            {shown.map((p) => (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the input above takes the keys.
              <div
                key={p.slug}
                id={`${listId}-${p.slug}`}
                role="option"
                tabIndex={-1}
                aria-selected={p === chosen}
                className="entry-panel-option picker-option"
                onClick={() => onPick(p.slug)}
              >
                <bdi dir="auto">{p.name}</bdi> <bdi className="token" dir="ltr">{`#${p.slug}`}</bdi>
                <span className="picker-status" data-status={p.status}>
                  {t(`project.status.${p.status}`)}
                </span>
              </div>
            ))}
          </div>
        )}
        <p className="entry-panel-keys">
          {t("project.picker.open")} <ActionKeys id="entry.save" />
        </p>
      </section>
    </div>
  );
}
