// The guided first entry (docs/SPEC.md "First run", ADR-0022 decision 8). The input starts
// with a suggested line, `#<first project> !d launch moves to March`, or without the `#`
// token when no project was typed (ADR-0022 addendum). Enter saves it as `ngz add` would;
// Continue skips the step, or leaves it once the entry is saved.
import type { NgzErrorCode } from "@ngz/contracts";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "../api/client.js";
import { ErrorLine, errorCode } from "../error-line.js";
import { ActionKeys } from "../shortcuts/cheat-sheet.js";
import { useShortcut } from "../shortcuts/shortcuts.js";

/** The suggested first entry. Tokens stay in Latin letters; the words are translated. */
export function suggestedEntry(slug: string | undefined, words: string): string {
  return slug === undefined ? `!d ${words}` : `#${slug} !d ${words}`;
}

/** Example tokens and what each means. Tokens are typed the same in every language. */
const TOKENS = [
  ["#atlas", "project"],
  ["!d", "type"],
  ["@sara", "person"],
  ["^today", "date"],
] as const;

export function FirstEntryStep({
  api,
  slug,
  onDone,
}: {
  api: ApiClient;
  /** The first project saved in the projects step, if any. */
  slug: string | undefined;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const ids = useId();
  const [text, setText] = useState(() => suggestedEntry(slug, t("firstRun.entry.example")));
  const [savedPath, setSavedPath] = useState<string>();
  const [error, setError] = useState<NgzErrorCode>();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  // Keyboard first: the step opens with the cursor in the entry.
  useEffect(() => input.current?.focus(), []);
  const continueButton = useRef<HTMLButtonElement>(null);
  // Once saved, Enter (on the focused button) moves on.
  useEffect(() => {
    if (savedPath !== undefined) continueButton.current?.focus();
  }, [savedPath]);

  const save = async () => {
    if (running.current || savedPath !== undefined || text.trim() === "") return;
    running.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const result = await api.call("entry.capture", { text });
      setSavedPath(result.path);
    } catch (e) {
      setError(errorCode(e));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  useShortcut("entry.save", () => void save(), savedPath === undefined);
  useShortcut("setup.continue", () => {
    if (!running.current) onDone();
  });

  const inputId = `${ids}-entry`;
  return (
    <section className="first-run" aria-labelledby={`${ids}-title`}>
      <h1 id={`${ids}-title`}>{t("firstRun.entry.title")}</h1>
      <p>{t("firstRun.entry.intro")}</p>
      <dl className="tokens">
        {TOKENS.map(([token, meaning]) => (
          <div key={token}>
            <dt>
              <code dir="ltr">{token}</code>
            </dt>
            <dd>{t(`firstRun.entry.tokens.${meaning}`)}</dd>
          </div>
        ))}
      </dl>
      <div className="field">
        <label htmlFor={inputId}>{t("firstRun.entry.label")}</label>
        <input
          id={inputId}
          className="entry-input"
          dir="auto"
          value={text}
          readOnly={busy || savedPath !== undefined}
          ref={input}
          onChange={(e) => setText(e.target.value)}
        />
      </div>
      {savedPath === undefined ? null : (
        <p role="status">
          {t("firstRun.entry.saved")} <bdi className="path">{savedPath}</bdi>
        </p>
      )}
      {error === undefined ? null : <ErrorLine code={error} />}
      <div className="actions">
        {savedPath === undefined ? (
          <button type="button" className="primary" disabled={busy} onClick={() => void save()}>
            {t("firstRun.entry.save")} <ActionKeys id="entry.save" />
          </button>
        ) : null}
        <button
          type="button"
          ref={continueButton}
          className={savedPath === undefined ? undefined : "primary"}
          disabled={busy}
          onClick={onDone}
        >
          {savedPath === undefined ? t("firstRun.entry.skip") : t("firstRun.entry.continue")}{" "}
          <ActionKeys id="setup.continue" />
        </button>
      </div>
    </section>
  );
}
