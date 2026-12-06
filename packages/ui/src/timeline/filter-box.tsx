// The timeline's filter box (ADR-0026 §1 and addendum, M1.10b). Always shown above the days,
// with its key: `f` puts the cursor in it, `Shift+F` clears it. The list follows as tokens are
// typed. While a `#`, `!` or `@` token is typed the capture input's suggestions show, with
// the same keys; otherwise `Enter` or `Esc` leaves the box for the list, keeping the filter.
// Tokens it can't use are named under it, and are left out of the filter.
import type { Vocabulary } from "@ngz/contracts";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { SuggestionList } from "../capture/suggestion-list.js";
import { insert, type Suggestion, suggest, tokenAt } from "../capture/suggestions.js";
import { ActionKeys } from "../shortcuts/cheat-sheet.js";
import { useShortcut } from "../shortcuts/shortcuts.js";
import { readFilter } from "./timeline-filter.js";

export function FilterBox({
  text,
  onChange,
  words,
  shown,
  total,
}: {
  text: string;
  onChange: (text: string) => void;
  /** The names the filter knows (filterWords). */
  words: Vocabulary;
  /** Entries the filter lets through, and all of them. */
  shown: number;
  total: number;
}) {
  const { t, i18n } = useTranslation();
  const ids = useId();
  const input = useRef<HTMLInputElement>(null);
  const [cursor, setCursor] = useState(text.length);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [choice, setChoice] = useState(0);
  const language = i18n.language === "ar" ? "ar" : "en";

  const token = useMemo(
    () => (focused ? tokenAt(text, cursor) : undefined),
    [focused, text, cursor],
  );
  const notes = useMemo(() => readFilter(text, words, token).notes, [text, words, token]);
  const suggestions = useMemo(
    () =>
      token === undefined || hidden
        ? []
        : suggest(words, token, language, (s) => t(`project.status.${s}`), { statuses: false }),
    [token, hidden, words, language, t],
  );
  const index = Math.min(choice, suggestions.length - 1);
  const chosen = suggestions[index];
  const typedWhole = token !== undefined && text.slice(token.start, token.end) === chosen?.token;
  const listOpen = chosen !== undefined && !typedWhole;

  // Where the cursor goes once the text with a chosen token is in the box.
  const pendingCursor = useRef<number>(undefined);
  useLayoutEffect(() => {
    const at = pendingCursor.current;
    if (at === undefined) return;
    pendingCursor.current = undefined;
    input.current?.setSelectionRange(at, at);
    setCursor(at);
  });

  const change = (value: string) => {
    onChange(value);
    setHidden(false);
    setChoice(0);
  };
  const choose = (s: Suggestion) => {
    if (token === undefined) return;
    const next = insert(text, token, s);
    change(next.text);
    pendingCursor.current = next.cursor;
  };
  const focus = () => {
    const el = input.current;
    if (el === null) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    setCursor(el.value.length);
  };
  const clear = () => change("");
  const leave = () => input.current?.blur();

  useShortcut("timeline.filter", focus);
  useShortcut("timeline.clearFilter", clear, text !== "");
  // In the box, Enter and Esc leave it for the list; while suggestions show, they come first.
  useShortcut("entry.save", leave, focused);
  useShortcut("input.leave", leave, focused);
  useShortcut("entry.acceptChips", () => chosen && choose(chosen), focused && listOpen);
  useShortcut("entry.save", () => chosen && choose(chosen), focused && listOpen);
  useShortcut("input.leave", () => setHidden(true), focused && listOpen);

  const inputId = `${ids}-filter`;
  return (
    <div className="timeline-filter">
      <div className="timeline-filter-row">
        <label htmlFor={inputId}>
          {t("timeline.filter.label")} <ActionKeys id="timeline.filter" />
        </label>
        <input
          id={inputId}
          ref={input}
          className="entry-panel-input"
          dir="auto"
          value={text}
          placeholder={t("timeline.filter.placeholder")}
          aria-describedby={`${ids}-notes ${ids}-count`}
          aria-autocomplete="list"
          aria-controls={listOpen ? `${ids}-suggestions` : undefined}
          aria-activedescendant={listOpen ? `${ids}-suggestions-${index}` : undefined}
          onChange={(e) => {
            change(e.target.value);
            setCursor(e.target.selectionStart ?? e.target.value.length);
          }}
          onSelect={(e) => setCursor(e.currentTarget.selectionStart ?? 0)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            if (!listOpen) return;
            const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
            if (step === 0) return;
            e.preventDefault();
            setChoice((index + step + suggestions.length) % suggestions.length);
          }}
        />
        {text === "" ? null : (
          <button type="button" onClick={clear}>
            {t("timeline.filter.clear")} <ActionKeys id="timeline.clearFilter" />
          </button>
        )}
      </div>
      {listOpen ? (
        <SuggestionList
          id={`${ids}-suggestions`}
          suggestions={suggestions}
          index={index}
          onChoose={choose}
        />
      ) : null}
      <ul id={`${ids}-notes`} className="timeline-filter-notes">
        {notes.map((n) => (
          <li key={`${n.kind}:${n.raw}`}>
            <bdi className="token" dir="auto">
              {n.raw}
            </bdi>{" "}
            {t(`timeline.filter.notes.${n.kind}`)}
          </li>
        ))}
      </ul>
      <p id={`${ids}-count`} className="timeline-filter-count" role="status">
        {shown === total ? null : t("timeline.filter.count", { shown, total })}
      </p>
    </div>
  );
}
