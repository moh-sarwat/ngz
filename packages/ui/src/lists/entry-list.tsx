// The one list of entries every screen uses (docs/SPEC.md "UX & keyboard", ADR-0024): today's
// entries now, a project's and the timeline later. Entries are grouped under headings; only
// the rows near the screen are in the page, so a list of thousands stays fast.
//
// Keys come from the shortcut registry: `j`/`k` move (and bring focus into the list from
// anywhere outside an input), `Enter` opens the entry in place to show all of it, `Enter` or
// `Esc` folds it back, `e` edits it in the capture input. Given the API, `x` resolves an open
// loop and `t`/`p`/`d` change the type, project and date, each in a small box under the entry
// (entry-panel.tsx), and `Del` moves the entry to the trash with an undo toast (undo.tsx).
// The list scrolls with the page.
import { SYSTEM_TYPES, type TodayEntry } from "@ngz/contracts";
import { useWindowVirtualizer } from "@tanstack/react-virtual";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "../api/client.js";
import { errorKey } from "../error-line.js";
import { useShortcut } from "../shortcuts/shortcuts.js";
import { EntryDetails } from "./entry-details.js";
import { type Choices, EntryPanel, firstLine, type PanelKind } from "./entry-panel.js";
import { useTrashedToast } from "./undo.js";

export { firstLine };

/** An entry as a list shows it: its summary and its type's labels. */
export type ListEntry = TodayEntry;

export interface ListGroup {
  /** Stable across reloads, e.g. the project's slug. */
  readonly key: string;
  readonly heading: ReactNode;
  readonly entries: readonly ListEntry[];
}

type Row =
  | { readonly kind: "heading"; readonly group: ListGroup }
  | { readonly kind: "entry"; readonly entry: ListEntry };

/** Sizes to start from, before a row is measured; on a 4 px grid. */
const HEADING_SIZE = 32;
const ENTRY_SIZE = 32;

/**
 * What `t` and `p` offer, read once and again when types.yaml, a project or the vault
 * changes. Undefined until read, or without the API.
 */
function useChoices(api: ApiClient | undefined): Choices | undefined {
  const [choices, setChoices] = useState<Choices>();
  useEffect(() => {
    if (api === undefined) return;
    let live = true;
    const load = () =>
      api.call("entry.choices", {}).then(
        (c) => {
          if (live) setChoices(c);
        },
        (e: unknown) => console.error(e),
      );
    void load();
    const stopChanged = api.on("vault.changed", ({ paths }) => {
      if (paths.some((p) => p === "types.yaml" || p === "projects" || p.startsWith("projects/"))) {
        void load();
      }
    });
    const stopSwitched = api.on("vault.switched", () => void load());
    return () => {
      live = false;
      stopChanged();
      stopSwitched();
    };
  }, [api]);
  return choices;
}

const isSystemType = (type: string) => (SYSTEM_TYPES as readonly string[]).includes(type);

/** Where `el` starts from the top of the page; the list scrolls with it. */
function useTopInPage(el: React.RefObject<HTMLElement | null>): number {
  const [top, setTop] = useState(0);
  useLayoutEffect(() => {
    const measure = () => {
      const node = el.current;
      if (node === null) return;
      const next = Math.round(node.getBoundingClientRect().top + window.scrollY);
      setTop((now) => (now === next ? now : next));
    };
    measure();
    // Content above the list (hints, a notice) moves it; a scroll or a resize re-reads it.
    window.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  });
  return top;
}

export function EntryList({
  groups,
  labelledBy,
  markedPath,
  markedLabel,
  whenShown,
  onEdit,
  api,
}: {
  /** For `x`, `t`, `p` and `d`; without it those keys do nothing. */
  api?: ApiClient | undefined;
  groups: readonly ListGroup[];
  /** The id of the list's title. */
  labelledBy: string;
  /** An entry to mark, e.g. the one open in the capture input. */
  markedPath?: string | undefined;
  /** Read out after the marked entry. */
  markedLabel?: string | undefined;
  /** The time a row shows. */
  whenShown: (entry: ListEntry) => string;
  /** `e` on an entry. */
  onEdit: (entry: ListEntry) => void;
}) {
  const { t, i18n } = useTranslation();
  const listRef = useRef<HTMLUListElement>(null);
  const choices = useChoices(api);
  const trashedToast = useTrashedToast();

  const { rows, entries } = useMemo(() => {
    const rows: Row[] = [];
    const entries: ListEntry[] = [];
    for (const group of groups) {
      rows.push({ kind: "heading", group });
      for (const entry of group.entries) {
        rows.push({ kind: "entry", entry });
        entries.push(entry);
      }
    }
    return { rows, entries };
  }, [groups]);
  const rowOf = useMemo(() => {
    const map = new Map<string, number>();
    rows.forEach((row, i) => {
      if (row.kind === "entry") map.set(row.entry.path, i);
    });
    return map;
  }, [rows]);

  // The entry the keys act on, by path so it survives a reload. If it went away, the one
  // now at its place in the list takes over.
  const [activePath, setActivePath] = useState<string>();
  const lastIndex = useRef(0);
  let activeIndex = entries.findIndex((e) => e.path === activePath);
  if (activeIndex < 0) activeIndex = Math.min(lastIndex.current, entries.length - 1);
  if (activeIndex >= 0) lastIndex.current = activeIndex;
  const active = activeIndex >= 0 ? entries[activeIndex] : undefined;

  const [expandedPath, setExpandedPath] = useState<string>();
  /** The box `x`, `t`, `p` or `d` opened under an entry; one at a time. */
  const [panel, setPanel] = useState<{ path: string; kind: PanelKind }>();
  /** Why the entry can't take the action just asked for; it goes when another key acts. */
  const [notice, setNotice] = useState<{ path: string; text: string }>();
  const [focusInside, setFocusInside] = useState(false);
  // Focus waits here until the row it goes to is in the page.
  const pendingFocus = useRef<string>(undefined);

  const top = useTopInPage(listRef);
  const virtualizer = useWindowVirtualizer<HTMLLIElement>({
    count: rows.length,
    estimateSize: (i) => (rows[i]?.kind === "heading" ? HEADING_SIZE : ENTRY_SIZE),
    getItemKey: (i) => {
      const row = rows[i];
      if (row === undefined) return i;
      return row.kind === "heading" ? `group:${row.group.key}` : row.entry.path;
    },
    // A row with no size yet (or a test page without layout) counts as its estimate.
    measureElement: (el) => {
      const height = el.getBoundingClientRect().height;
      if (height > 0) return height;
      return el.getAttribute("data-kind") === "heading" ? HEADING_SIZE : ENTRY_SIZE;
    },
    overscan: 8,
    scrollMargin: top,
    // Start where the page is, so showing the list never scrolls it.
    initialOffset: () => window.scrollY,
  });

  const rowElement = useCallback(
    (path: string) =>
      listRef.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`) ?? null,
    [],
  );

  // After each render: give focus to the row waiting for it, once it is in the page. If the
  // focused row went away (the entry was trashed or moved), focus goes to the one now in its
  // place instead of falling out of the list.
  const focusWasInside = useRef(false);
  useLayoutEffect(() => {
    const list = listRef.current;
    const lost = focusWasInside.current && !list?.contains(document.activeElement);
    if (lost && (document.activeElement === null || document.activeElement === document.body)) {
      if (active !== undefined && pendingFocus.current === undefined) {
        pendingFocus.current = active.path;
      }
    }
    const path = pendingFocus.current;
    if (path !== undefined) {
      const el = rowElement(path);
      if (el !== null) {
        pendingFocus.current = undefined;
        el.focus();
      }
    }
    focusWasInside.current = list?.contains(document.activeElement) ?? false;
  });

  const focusEntry = (index: number) => {
    const entry = entries[index];
    if (entry === undefined) return;
    setActivePath(entry.path);
    lastIndex.current = index;
    const el = rowElement(entry.path);
    if (el !== null) {
      el.focus();
      return;
    }
    pendingFocus.current = entry.path;
    const row = rowOf.get(entry.path);
    if (row !== undefined) virtualizer.scrollToIndex(row, { align: "auto" });
  };

  /** `j`/`k`: from outside the list, focus goes to the entry the keys act on. */
  const move = (step: 1 | -1) => {
    if (entries.length === 0) return;
    setPanel(undefined);
    setNotice(undefined);
    const inside = listRef.current?.contains(document.activeElement) ?? false;
    const from = Math.max(activeIndex, 0);
    focusEntry(inside ? Math.min(Math.max(from + step, 0), entries.length - 1) : from);
  };

  const any = entries.length > 0;
  useShortcut("list.next", () => move(1), any);
  useShortcut("list.previous", () => move(-1), any);
  // While a box is open under an entry, it takes Enter and Esc; the list's keys wait.
  const keys = any && focusInside && panel === undefined;
  useShortcut(
    "list.open",
    () => {
      if (active === undefined) return;
      setExpandedPath((open) => (open === active.path ? undefined : active.path));
    },
    keys,
  );
  useShortcut(
    "list.edit",
    () => {
      if (active !== undefined) onEdit(active);
    },
    keys,
  );
  useShortcut("dialog.close", () => setExpandedPath(undefined), keys && !!expandedPath);

  /** Opens a box under the active entry, or says why this entry can't take the action. */
  const act = (kind: PanelKind) => {
    if (active === undefined) return;
    setNotice(undefined);
    if (kind === "resolve" && !active.open) {
      setNotice({ path: active.path, text: t("list.resolve.notOpen") });
    } else if (kind === "type" && isSystemType(active.type)) {
      setNotice({ path: active.path, text: t("list.changeType.system") });
    } else {
      setPanel({ path: active.path, kind });
    }
  };
  const canAct = keys && api !== undefined && choices !== undefined;
  useShortcut("list.resolve", () => act("resolve"), canAct);
  useShortcut("list.changeType", () => act("type"), canAct);
  useShortcut("list.changeProject", () => act("project"), canAct);
  useShortcut("list.changeDate", () => act("date"), canAct);

  /** `Del`: to the trash. The list reloads without it, and focus goes to the entry in its place. */
  const trash = () => {
    if (active === undefined || api === undefined) return;
    const { path } = active;
    setNotice(undefined);
    api.call("entry.trash", { path }).then(
      () => trashedToast?.(),
      (error: unknown) => setNotice({ path, text: t(`errors.${errorKey(error)}`) }),
    );
  };
  useShortcut("list.trash", trash, keys && api !== undefined);

  /** Closes the box; focus goes back to its entry, wherever the list now shows it. */
  const closePanel = () => {
    if (panel !== undefined) pendingFocus.current = panel.path;
    setPanel(undefined);
  };

  const label = (entry: ListEntry) =>
    i18n.language === "ar" ? entry.typeLabel.labelAr : entry.typeLabel.label;

  return (
    <ul
      ref={listRef}
      aria-labelledby={labelledBy}
      className="entry-list"
      style={{ blockSize: virtualizer.getTotalSize() }}
      onFocus={() => setFocusInside(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocusInside(false);
      }}
    >
      {virtualizer.getVirtualItems().map((item) => {
        const row = rows[item.index];
        if (row === undefined) return null;
        const style = {
          transform: `translateY(${item.start - virtualizer.options.scrollMargin}px)`,
        };
        if (row.kind === "heading") {
          return (
            <li
              key={item.key}
              ref={virtualizer.measureElement}
              data-index={item.index}
              data-kind="heading"
              className="entry-list-row entry-list-heading"
              style={style}
            >
              <h4>{row.group.heading}</h4>
            </li>
          );
        }
        const { entry } = row;
        const isActive = entry.path === active?.path;
        const expanded = entry.path === expandedPath;
        const marked = entry.path === markedPath;
        return (
          // A click focuses the row, which makes it the one the keys act on.
          <li
            key={item.key}
            ref={virtualizer.measureElement}
            data-index={item.index}
            data-kind="entry"
            data-path={entry.path}
            tabIndex={isActive ? 0 : -1}
            className="entry-list-row entry-row"
            data-active={isActive ? "true" : undefined}
            data-expanded={expanded ? "true" : undefined}
            data-open={entry.open ? "true" : undefined}
            aria-current={marked ? "true" : undefined}
            style={style}
            onFocus={() => setActivePath(entry.path)}
          >
            <div className="entry-row-line">
              <span className="entry-row-type">{label(entry)}</span>
              {/* Open, the whole text shows below; the first line is not said twice. */}
              <span className="entry-row-body" dir="auto">
                {expanded ? null : firstLine(entry.body)}
              </span>
              <time className="entry-row-time" dir="ltr" dateTime={entry.occurred}>
                {whenShown(entry)}
              </time>
              {marked && markedLabel !== undefined ? (
                <span className="visually-hidden">{markedLabel}</span>
              ) : null}
            </div>
            {expanded ? <EntryDetails entry={entry} typeLabel={label(entry)} /> : null}
            {notice?.path === entry.path && isActive ? (
              <p className="entry-notice" role="status">
                {notice.text}
              </p>
            ) : null}
            {panel?.path === entry.path && api !== undefined && choices !== undefined ? (
              <EntryPanel
                kind={panel.kind}
                entry={entry}
                api={api}
                choices={choices}
                close={closePanel}
              />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
