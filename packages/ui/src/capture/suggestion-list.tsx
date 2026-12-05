// The list under the capture input while a `#`, `!` or `@` token is typed (M1.7c). The input
// keeps focus and takes the keys: the arrows move, Tab or Enter puts the chosen token in the
// text, Esc hides the list (capture-screen.tsx). A click chooses too.
import type { Vocabulary } from "@ngz/contracts";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "../api/client.js";
import { ActionKeys } from "../shortcuts/cheat-sheet.js";
import type { Suggestion } from "./suggestions.js";

/** Whether a change to this path can change what is suggested. */
const changesWords = (path: string) =>
  path === "types.yaml" ||
  path === "people.yaml" ||
  path === "projects" ||
  path.startsWith("projects/");

/** The names to suggest, read once and again when they may have changed. */
export function useVocabulary(api: ApiClient): Vocabulary | undefined {
  const [words, setWords] = useState<Vocabulary>();
  useEffect(() => {
    let live = true;
    const load = () =>
      api.call("entry.vocabulary", {}).then(
        (w) => {
          if (live) setWords(w);
        },
        (e: unknown) => console.error(e),
      );
    void load();
    const stopChanged = api.on("vault.changed", ({ paths }) => {
      if (paths.some(changesWords)) void load();
    });
    const stopSwitched = api.on("vault.switched", () => void load());
    return () => {
      live = false;
      stopChanged();
      stopSwitched();
    };
  }, [api]);
  return words;
}

export function SuggestionList({
  id,
  suggestions,
  index,
  onChoose,
}: {
  id: string;
  suggestions: readonly Suggestion[];
  index: number;
  onChoose: (suggestion: Suggestion) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="suggestions">
      <div id={id} role="listbox" aria-label={t("capture.suggestions.label")}>
        {suggestions.map((s, i) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the input above takes the keys.
          <div
            key={s.id}
            id={`${id}-${i}`}
            role="option"
            tabIndex={-1}
            aria-selected={i === index}
            className="suggestion"
            // Keeps focus in the input.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onChoose(s)}
          >
            <bdi className="token" dir="ltr">
              {s.token}
            </bdi>{" "}
            <bdi dir="auto" className="suggestion-label">
              {s.label}
            </bdi>
          </div>
        ))}
      </div>
      <p className="suggestions-keys">
        {t("capture.suggestions.choose")} <ActionKeys id="entry.acceptChips" />{" "}
        <ActionKeys id="entry.save" /> · {t("capture.suggestions.hide")}{" "}
        <ActionKeys id="input.leave" />
      </p>
    </div>
  );
}
