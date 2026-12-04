// The capture screen, the app's home (docs/SPEC.md "UX & keyboard", ADR-0023). One input:
// chips appear under it as tokens are read, `Enter` saves at once, `Shift+Enter` adds a line.
// A `#name` that names no project is offered as a new one; `Alt+Enter` creates it, then saves
// the line into it. Projects are never created without that key or click. Saving never waits
// for a preview: the preview only shows what a save would do.
import type { CaptureHint, CapturePreview, CaptureWarning, NgzErrorCode } from "@ngz/contracts";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "../api/client.js";
import { ErrorLine, errorCode } from "../error-line.js";
import { isSlug, suggestSlug } from "../first-run/slug.js";
import { ActionKeys } from "../shortcuts/cheat-sheet.js";
import { useShortcut } from "../shortcuts/shortcuts.js";
import { Chips } from "./chips.js";
import { HintList, needsAttention } from "./hint-list.js";

/** The input grows with the text up to this many lines, then scrolls. */
const MAX_ROWS = 8;

interface Saved {
  readonly project: string | undefined;
  readonly hints: readonly CaptureHint[];
  readonly warnings: readonly CaptureWarning[];
}

/** "Create project X?" waiting for a slug, because none could be filled in from the name. */
interface AskSlug {
  readonly name: string;
  readonly slug: string;
}

export function CaptureScreen({ api }: { api: ApiClient }) {
  const { t } = useTranslation();
  const ids = useId();
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<CapturePreview>();
  const [saved, setSaved] = useState<Saved>();
  const [error, setError] = useState<NgzErrorCode>();
  const [ask, setAsk] = useState<AskSlug>();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const slugInput = useRef<HTMLInputElement>(null);
  const latestText = useRef(text);
  latestText.current = text;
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
  useEffect(() => {
    if (ask !== undefined) slugInput.current?.focus();
  }, [ask]);
  // A project added or renamed elsewhere changes what the line means: read it again.
  useEffect(
    () => api.on("vault.changed", () => requestPreview(latestText.current)),
    [api, requestPreview],
  );

  const focusInput = () => input.current?.focus();

  const change = (value: string) => {
    setText(value);
    setSaved(undefined);
    setError(undefined);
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
      setSaved(done);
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

  const capture = async (): Promise<Saved> => {
    const result = await api.call("entry.capture", { text: latestText.current });
    return { project: result.entry.project, hints: result.hints, warnings: result.warnings };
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
  useShortcut("input.leave", () => (ask === undefined ? input.current?.blur() : cancelAsk()));
  useShortcut("input.focus", focusInput);
  useShortcut("go.capture", focusInput);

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
        aria-describedby={`${ids}-read`}
        onChange={(e) => change(e.target.value)}
      />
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
      {saved === undefined ? null : (
        <div role="status" className="capture-saved">
          <p>
            {saved.project === undefined ? (
              t("capture.saved.inbox")
            ) : (
              <>
                {t("capture.saved.inProject")}{" "}
                <bdi className="token" dir="ltr">{`#${saved.project}`}</bdi>
              </>
            )}
          </p>
          <HintList hints={saved.hints} warnings={saved.warnings} />
        </div>
      )}
      {error === undefined ? null : <ErrorLine code={error} />}
    </section>
  );
}
