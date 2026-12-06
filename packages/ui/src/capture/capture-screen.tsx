// The capture screen, the app's home (docs/SPEC.md "UX & keyboard", ADR-0023). One input:
// chips appear under it as tokens are read, `Enter` saves at once, `Shift+Enter` adds a line.
// A `#name` that names no project is offered as a new one; `Alt+Enter` creates it, then saves
// the line into it. Projects are never created without that key or click. Saving never waits
// for a preview: the preview only shows what a save would do.
//
// `↑` in an empty input brings back the newest entry in the vault to edit (ADR-0023 §4):
// `Enter` saves over it, `Esc` cancels and changes nothing. Today's entries sit below;
// `e` on one of them opens it here the same way (ADR-0024), when the input is empty.
//
// The quick-capture window (ADR-0029) shows this screen without today's entries; there `Esc`
// closes the window, and a save tells the window so it can close.
import type {
  CaptureHint,
  CapturePreview,
  CaptureWarning,
  EntryForEdit,
  NgzErrorCode,
} from "@ngz/contracts";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "../api/client.js";
import { ErrorLine, errorCode } from "../error-line.js";
import { isSlug, suggestSlug } from "../first-run/slug.js";
import { ActionKeys } from "../shortcuts/cheat-sheet.js";
import { useShortcut } from "../shortcuts/shortcuts.js";
import { Chips } from "./chips.js";
import { HintList, needsAttention } from "./hint-list.js";
import { SuggestionList, useVocabulary } from "./suggestion-list.js";
import { insert, type Suggestion, suggest, tokenAt } from "./suggestions.js";
import { TodayList } from "./today-list.js";

/** The input grows with the text up to this many lines, then scrolls. */
const MAX_ROWS = 8;

interface Saved {
  /** `edit` saved over an entry; `unchanged` found nothing to save. */
  readonly kind: "new" | "edit" | "unchanged";
  readonly project: string | undefined;
  readonly hints: readonly CaptureHint[];
  readonly warnings: readonly CaptureWarning[];
}

/** "Create project X?" waiting for a slug, because none could be filled in from the name. */
interface AskSlug {
  readonly name: string;
  readonly slug: string;
}

/** The entry open in the input, the hash it was read with, and how it was opened. */
interface Editing {
  readonly path: string;
  readonly hash: string | null;
  /** `last`: with ↑, the newest entry; `list`: with `e` on a list item. */
  readonly from: "last" | "list";
}

/** Why nothing was opened to edit. */
type NotOpened = "nothing" | "inputBusy";

/** What the quick-capture window needs to hear from the screen (ADR-0029). */
export interface QuickHooks {
  /** Saved. `attention`: the result has something to read, so the window waits for Esc. */
  readonly onSaved: (attention: boolean) => void;
  /** `Esc` with nothing else to close. */
  readonly onCancel: () => void;
}

export function CaptureScreen({
  api,
  draft = "",
  onDraftChange,
  editPath,
  quick,
}: {
  api: ApiClient;
  /** Shown in the quick-capture window (ADR-0029). */
  quick?: QuickHooks | undefined;
  /** Text typed and not saved when the screen was left; it comes back (ADR-0025 §7). */
  draft?: string;
  /** Told the text not saved yet; an entry being edited counts as none. */
  onDraftChange?: (text: string) => void;
  /** An entry to open in the input on arrival: `e` on another screen. */
  editPath?: string | undefined;
}) {
  const { t, i18n } = useTranslation();
  const ids = useId();
  const [text, setText] = useState(draft);
  const [preview, setPreview] = useState<CapturePreview>();
  const [saved, setSaved] = useState<Saved>();
  const [error, setError] = useState<NgzErrorCode>();
  const [ask, setAsk] = useState<AskSlug>();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Editing>();
  const [notOpened, setNotOpened] = useState<NotOpened>();
  const running = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const slugInput = useRef<HTMLInputElement>(null);
  const latestText = useRef(text);
  latestText.current = text;
  const editingRef = useRef(editing);
  editingRef.current = editing;
  const quickRef = useRef(quick);
  quickRef.current = quick;
  // Each preview asked for gets a number; an answer to an older one is dropped.
  const previewSeq = useRef(0);

  const requestPreview = useCallback(
    (value: string) => {
      const seq = ++previewSeq.current;
      if (value.trim() === "") {
        setPreview(undefined);
        return;
      }
      api.call("entry.preview", { text: value }).then(
        (p) => {
          if (seq === previewSeq.current) setPreview(p);
        },
        (e: unknown) => {
          console.error(e);
          if (seq === previewSeq.current) setPreview(undefined);
        },
      );
    },
    [api],
  );

  // Keyboard first: the screen opens with the cursor in the input.
  useEffect(() => input.current?.focus(), []);
  // Text brought back from before the screen was left shows its chips again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, on arrival.
  useEffect(() => requestPreview(latestText.current), []);
  const draftRef = useRef(onDraftChange);
  draftRef.current = onDraftChange;
  useEffect(() => draftRef.current?.(editing === undefined ? text : ""), [text, editing]);
  useEffect(() => {
    if (ask !== undefined) slugInput.current?.focus();
  }, [ask]);
  // A project added or renamed elsewhere changes what the line means: read it again.
  useEffect(
    () => api.on("vault.changed", () => requestPreview(latestText.current)),
    [api, requestPreview],
  );

  const focusInput = () => input.current?.focus();

  // Suggestions while a `#`, `!` or `@` token is typed (M1.7c): shown while the input has
  // focus and the cursor is in such a token, until Esc hides them or the text changes.
  const words = useVocabulary(api);
  const [cursor, setCursor] = useState(draft.length);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [choice, setChoice] = useState(0);
  const token = useMemo(
    () => (focused && !hidden ? tokenAt(text, cursor) : undefined),
    [focused, hidden, text, cursor],
  );
  const language = i18n.language === "ar" ? "ar" : "en";
  const suggestions = useMemo(
    () =>
      token === undefined || words === undefined
        ? []
        : suggest(words, token, language, (s) => t(`project.status.${s}`)),
    [token, words, language, t],
  );
  const index = Math.min(choice, suggestions.length - 1);
  const chosen = suggestions[index];
  // Where the cursor goes once the text with a chosen token is in the input.
  const pendingCursor = useRef<number>(undefined);
  useLayoutEffect(() => {
    const at = pendingCursor.current;
    if (at === undefined) return;
    pendingCursor.current = undefined;
    input.current?.setSelectionRange(at, at);
    setCursor(at);
  });

  const change = (value: string) => {
    setText(value);
    setHidden(false);
    setChoice(0);
    setSaved(undefined);
    setError(undefined);
    setNotOpened(undefined);
    requestPreview(value);
  };

  /** Runs one save at a time; the input keeps its text if it fails. */
  const run = async (work: () => Promise<Saved>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const done = await work();
      previewSeq.current++;
      setText("");
      setPreview(undefined);
      setAsk(undefined);
      setEditing(undefined);
      setSaved(done);
      quickRef.current?.onSaved(needsAttention(done.hints) || done.warnings.length > 0);
    } catch (e) {
      setError(errorCode(e));
      // A project may have been made before the save failed: read the line again.
      requestPreview(latestText.current);
    } finally {
      running.current = false;
      setBusy(false);
      focusInput();
    }
  };

  /** Saves the text: over the entry being edited, else as a new entry. */
  const capture = async (): Promise<Saved> => {
    const text = latestText.current;
    const open = editingRef.current;
    if (open !== undefined) {
      const result = await api.call("entry.update", { path: open.path, hash: open.hash, text });
      return {
        kind: result.changed ? "edit" : "unchanged",
        project: result.entry.project,
        hints: result.hints,
        warnings: result.warnings,
      };
    }
    const result = await api.call("entry.capture", { text });
    return {
      kind: "new",
      project: result.entry.project,
      hints: result.hints,
      warnings: result.warnings,
    };
  };

  /** Opens an entry in the input to edit; never over text already there. */
  const openForEdit = async (
    from: Editing["from"],
    read: () => Promise<EntryForEdit | undefined>,
  ) => {
    if (running.current) return;
    setError(undefined);
    setSaved(undefined);
    if (latestText.current !== "") {
      setNotOpened("inputBusy");
      return;
    }
    running.current = true;
    setNotOpened(undefined);
    try {
      const entry = await read();
      // Typing began while it was asked for: the text typed wins.
      if (latestText.current !== "") return;
      if (entry === undefined) {
        setNotOpened("nothing");
        return;
      }
      setEditing({ path: entry.path, hash: entry.hash, from });
      setText(entry.text);
      requestPreview(entry.text);
      // The cursor goes to the end, where the tokens are.
      input.current?.focus();
      requestAnimationFrame(() => {
        const el = input.current;
        el?.setSelectionRange(el.value.length, el.value.length);
      });
    } catch (e) {
      setError(errorCode(e));
    } finally {
      running.current = false;
    }
  };

  /** `↑` in an empty input: the newest entry in the vault. */
  const editLast = () =>
    openForEdit("last", async () => (await api.call("entry.latest", {})).entry);

  /** `e` on a list item: that entry. */
  const editFromList = (path: string) =>
    openForEdit("list", async () => (await api.call("entry.read", { path })).entry);

  // `e` on the project screen brought us here with an entry to open.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per entry asked for.
  useEffect(() => {
    if (editPath !== undefined) void editFromList(editPath);
  }, [editPath]);

  const cancelEdit = () => {
    previewSeq.current++;
    setEditing(undefined);
    setText("");
    setPreview(undefined);
    setError(undefined);
    focusInput();
  };

  const save = () => {
    if (latestText.current.trim() === "") return;
    void run(capture);
  };

  const createAndSave = (name: string, slug: string) => {
    void run(async () => {
      try {
        await api.call("project.add", { slug, name });
      } catch (e) {
        // A slug that is taken, or that can't be used: ask for another, keeping the line.
        setAsk({ name, slug });
        throw e;
      }
      return capture();
    });
  };

  const offerCreate = () => {
    const name = preview?.newProject;
    if (name === undefined || running.current) return;
    const slug = suggestSlug(name);
    if (isSlug(slug)) createAndSave(name, slug);
    else setAsk({ name, slug });
  };

  const confirmSlug = () => {
    if (ask === undefined || !isSlug(ask.slug)) return;
    createAndSave(ask.name, ask.slug);
  };

  const cancelAsk = () => {
    setAsk(undefined);
    setError(undefined);
    focusInput();
  };

  useShortcut("entry.save", () => (ask === undefined ? save() : confirmSlug()));
  // Until the AI exists, Tab and Mod+Enter save as Enter does (M1 plan, ADR-0023).
  useShortcut("entry.acceptChips", save, ask === undefined);
  useShortcut("entry.saveAsTyped", save, ask === undefined);
  useShortcut("entry.createProject", offerCreate, ask === undefined && !!preview?.newProject);
  useShortcut(
    "entry.editLast",
    () => void editLast(),
    text === "" && editing === undefined && ask === undefined && !busy,
  );
  useShortcut("input.leave", () => {
    if (ask !== undefined) cancelAsk();
    else if (editing !== undefined) cancelEdit();
    else if (quick !== undefined) quick.onCancel();
    else input.current?.blur();
  });
  useShortcut("input.focus", focusInput);
  useShortcut("go.capture", focusInput);

  /** Puts the chosen token in the text, with a space after it, as if typed whole. */
  const choose = (s: Suggestion) => {
    if (token === undefined) return;
    const next = insert(text, token, s);
    change(next.text);
    pendingCursor.current = next.cursor;
  };
  // A word already typed whole needs no list: Enter saves and Esc cancels as usual, so a
  // finished line, or an entry opened to edit (its `!type` at the end), is never held back.
  const typedWhole = token !== undefined && text.slice(token.start, token.end) === chosen?.token;
  const listOpen = chosen !== undefined && !typedWhole && ask === undefined && !busy;
  // While the list shows, its keys come first: registered last, so these handlers win.
  useShortcut("entry.acceptChips", () => chosen && choose(chosen), listOpen);
  useShortcut("entry.save", () => chosen && choose(chosen), listOpen);
  useShortcut("input.leave", () => setHidden(true), listOpen);

  const newProject = ask === undefined ? preview?.newProject : undefined;
  // The offer says what this hint would say.
  const hints = (preview?.hints ?? []).filter(
    (h) =>
      !(h.code === "PROJECT_NOT_MATCHED" && newProject !== undefined && h.raw === `#${newProject}`),
  );
  const rows = Math.min(Math.max(text.split("\n").length, 1), MAX_ROWS);
  const inputId = `${ids}-entry`;
  const slugId = `${ids}-slug`;
  const slugBad = ask !== undefined && ask.slug !== "" && !isSlug(ask.slug);

  return (
    <section className="capture" aria-labelledby={`${ids}-title`}>
      <h2 id={`${ids}-title`} className="visually-hidden">
        {t("capture.title")}
      </h2>
      <label htmlFor={inputId} className="visually-hidden">
        {t("capture.label")}
      </label>
      <textarea
        id={inputId}
        ref={input}
        className="capture-input"
        dir="auto"
        rows={rows}
        value={text}
        readOnly={busy}
        placeholder={t("capture.placeholder")}
        data-attention={needsAttention(preview?.hints ?? []) ? "true" : undefined}
        data-editing={editing === undefined ? undefined : "true"}
        aria-describedby={editing === undefined ? `${ids}-read` : `${ids}-editing ${ids}-read`}
        aria-autocomplete="list"
        aria-controls={listOpen ? `${ids}-suggestions` : undefined}
        aria-activedescendant={listOpen ? `${ids}-suggestions-${index}` : undefined}
        onChange={(e) => {
          change(e.target.value);
          setCursor(e.target.selectionStart);
        }}
        onSelect={(e) => setCursor(e.currentTarget.selectionStart)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(e) => {
          if (!listOpen) return;
          const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
          if (step === 0) return;
          // The list's, not the cursor's or ↑'s (edit the last entry).
          e.preventDefault();
          setChoice((index + step + suggestions.length) % suggestions.length);
        }}
      />
      {listOpen ? (
        <SuggestionList
          id={`${ids}-suggestions`}
          suggestions={suggestions}
          index={index}
          onChoose={choose}
        />
      ) : null}
      {editing === undefined ? null : (
        <p id={`${ids}-editing`} className="capture-editing">
          {t(editing.from === "last" ? "capture.editing.notice" : "capture.editing.noticeList")}{" "}
          <span className="capture-editing-keys">
            {t("capture.editing.save")} <ActionKeys id="entry.save" />
          </span>{" "}
          <button type="button" disabled={busy} onClick={cancelEdit}>
            {t("capture.editing.cancel")} <ActionKeys id="input.leave" />
          </button>
        </p>
      )}
      <div id={`${ids}-read`} className="capture-read">
        {preview === undefined ? null : <Chips preview={preview} />}
        <HintList hints={hints} />
      </div>
      {newProject === undefined ? null : (
        <p className="capture-offer">
          {t("capture.newProject.offer")}{" "}
          <bdi className="token" dir="ltr">
            {newProject}
          </bdi>{" "}
          <button type="button" disabled={busy} onClick={offerCreate}>
            {t("capture.newProject.create")} <ActionKeys id="entry.createProject" />
          </button>
        </p>
      )}
      {ask === undefined ? null : (
        <div className="capture-offer">
          <label htmlFor={slugId}>
            {t("capture.newProject.slugFor")}{" "}
            <bdi className="token" dir="ltr">
              {ask.name}
            </bdi>
          </label>
          <span className="slug-input" dir="ltr">
            #
            <input
              id={slugId}
              ref={slugInput}
              value={ask.slug}
              readOnly={busy}
              aria-invalid={slugBad}
              onChange={(e) => setAsk({ name: ask.name, slug: e.target.value })}
            />
          </span>
          {slugBad ? <p className="error">{t("firstRun.projects.slugRule")}</p> : null}
          <div className="actions">
            <button
              type="button"
              className="primary"
              disabled={busy || !isSlug(ask.slug)}
              onClick={confirmSlug}
            >
              {t("capture.newProject.create")} <ActionKeys id="entry.save" />
            </button>
            <button type="button" disabled={busy} onClick={cancelAsk}>
              {t("capture.newProject.cancel")} <ActionKeys id="input.leave" />
            </button>
          </div>
        </div>
      )}
      {notOpened === undefined ? null : (
        <p role="status" className="capture-saved">
          {t(`capture.editing.${notOpened}`)}
        </p>
      )}
      {saved === undefined ? null : (
        <div role="status" className="capture-saved">
          <p>
            {saved.kind === "unchanged" ? (
              t("capture.saved.unchanged")
            ) : saved.project === undefined ? (
              t(saved.kind === "edit" ? "capture.saved.editInbox" : "capture.saved.inbox")
            ) : (
              <>
                {t(
                  saved.kind === "edit" ? "capture.saved.editInProject" : "capture.saved.inProject",
                )}{" "}
                <bdi className="token" dir="ltr">{`#${saved.project}`}</bdi>
              </>
            )}
          </p>
          <HintList hints={saved.hints} warnings={saved.warnings} />
        </div>
      )}
      {error === undefined ? null : <ErrorLine code={error} />}
      {quick === undefined ? (
        <TodayList
          api={api}
          editingPath={editing?.path}
          onEdit={(entry) => void editFromList(entry.path)}
        />
      ) : null}
    </section>
  );
}
