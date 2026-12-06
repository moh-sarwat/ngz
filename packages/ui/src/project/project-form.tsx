// The box that adds or renames a project (ADR-0025 §4, M1.9c): one box with the name and the
// short name (slug). Adding, the short name follows the name until it is typed in, as on the
// first-run screen. Renaming, a new name only edits the project file; a new short name asks
// first, saying how many entries will change, then runs the same rename as
// `ngz project rename` (ADR-0015). Enter saves (or goes on to the question), Esc closes or
// goes back from the question.
import type { ApiOutput } from "@ngz/contracts";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "../api/client.js";
import { ErrorLine } from "../error-line.js";
import { isSlug, suggestSlug } from "../first-run/slug.js";
import { formatLocale } from "../i18n/i18n.js";
import { useFocusOnOpen, useSave } from "../lists/entry-panel.js";
import { useOpenBox } from "../open-box.js";
import { ActionKeys } from "../shortcuts/cheat-sheet.js";
import { useShortcut } from "../shortcuts/shortcuts.js";

type Problem = "slugMissing" | "slugRule" | "nameMissing";

/** What is wrong with the fields before saving, or nothing. */
export function checkProjectFields(name: string, slug: string): Problem | undefined {
  if (name.trim() === "") return "nameMissing";
  if (slug.trim() === "") return "slugMissing";
  if (!isSlug(slug.trim())) return "slugRule";
  return undefined;
}

export type ProjectFormProps = {
  api: ApiClient;
  /** Closes the box: after a save, or on Esc. */
  close: () => void;
} & (
  | {
      mode: "add";
      /** What was typed in the picker, as the first name. */
      initialName: string;
      onSaved: (slug: string) => void;
    }
  | {
      mode: "rename";
      project: { slug: string; name: string };
      /** Entries now in the project: the question before a new short name says how many. */
      entryCount: number;
      onSaved: (result: ApiOutput<"project.rename">) => void;
    }
);

export function ProjectForm(props: ProjectFormProps) {
  const { t } = useTranslation();
  const ids = useId();
  const { api } = props;
  useOpenBox();
  const nameInput = useFocusOnOpen<HTMLInputElement>();
  const startName =
    props.mode === "add" ? props.initialName.trim().replace(/^#/u, "") : props.project.name;
  const startSlug = props.mode === "add" ? suggestSlug(startName) : props.project.slug;
  const [name, setName] = useState(startName);
  const [slug, setSlug] = useState(startSlug);
  const [slugEdited, setSlugEdited] = useState(props.mode === "rename");
  const [problem, setProblem] = useState<Problem>();
  const [asking, setAsking] = useState(false);
  // Back from the question (Esc, or a failed rename): the cursor goes to the short name.
  const slugInput = useRef<HTMLInputElement>(null);
  const wasAsking = useRef(false);
  useEffect(() => {
    if (wasAsking.current && !asking) slugInput.current?.focus();
    wasAsking.current = asking;
  }, [asking]);
  const { error, run } = useSave(props.close);

  const send = () => {
    if (props.mode === "add") {
      const { onSaved } = props;
      run(() =>
        api
          .call("project.add", { slug: slug.trim(), name: name.trim() })
          .then((r) => onSaved(r.project.slug)),
      );
      return;
    }
    const { onSaved, project } = props;
    run(() =>
      api
        .call("project.rename", { slug: project.slug, name: name.trim(), newSlug: slug.trim() })
        .then(onSaved, (e: unknown) => {
          // Back to the fields, so the short name can be changed (taken, or a file broke).
          setAsking(false);
          throw e;
        }),
    );
  };

  const save = () => {
    const found = checkProjectFields(name, slug);
    setProblem(found);
    if (found !== undefined) return;
    if (props.mode === "rename" && slug.trim() !== props.project.slug && !asking) {
      setAsking(true);
      return;
    }
    send();
  };
  const back = () => (asking ? setAsking(false) : props.close());
  useShortcut("entry.save", save);
  useShortcut("input.leave", back);
  // Focus left the inputs (a click on the question): Esc still works.
  useShortcut("dialog.close", back);

  const label = props.mode === "add" ? t("project.form.addLabel") : t("project.form.renameLabel");
  return (
    <fieldset className="entry-panel project-form">
      <legend className="entry-panel-label">{label}</legend>
      {asking && props.mode === "rename" ? (
        <RenameQuestion
          from={props.project.slug}
          to={slug.trim()}
          entryCount={props.entryCount}
          onConfirm={send}
          onBack={back}
        />
      ) : (
        <>
          <div className="field">
            <label htmlFor={`${ids}-name`}>{t("project.form.name")}</label>
            <input
              ref={nameInput}
              id={`${ids}-name`}
              className="entry-panel-input"
              dir="auto"
              value={name}
              aria-invalid={problem === "nameMissing"}
              aria-describedby={problem === "nameMissing" ? `${ids}-problem` : undefined}
              onChange={(e) => {
                setName(e.target.value);
                if (!slugEdited) setSlug(suggestSlug(e.target.value));
                setProblem(undefined);
              }}
            />
          </div>
          <div className="field">
            <label htmlFor={`${ids}-slug`}>{t("project.form.slug")}</label>
            <input
              ref={slugInput}
              id={`${ids}-slug`}
              className="entry-panel-input token"
              dir="ltr"
              value={slug}
              placeholder="atlas-launch"
              aria-invalid={problem === "slugMissing" || problem === "slugRule"}
              aria-describedby={
                problem === "slugMissing" || problem === "slugRule" ? `${ids}-problem` : undefined
              }
              onChange={(e) => {
                setSlug(e.target.value);
                setSlugEdited(true);
                setProblem(undefined);
              }}
            />
          </div>
          {problem === undefined ? null : (
            <p id={`${ids}-problem`} className="field-problem" role="alert">
              {t(`project.form.${problem}`)}
            </p>
          )}
          {props.mode === "rename" ? (
            <p className="entry-panel-help">{t("project.form.slugHelp")}</p>
          ) : null}
          <p className="entry-panel-keys">
            {t("list.panel.save")} <ActionKeys id="entry.save" /> · {t("list.panel.cancel")}{" "}
            <ActionKeys id="input.leave" />
          </p>
        </>
      )}
      {error === undefined ? null : <ErrorLine code={error} />}
    </fieldset>
  );
}

/** Before a new short name: what will change. Enter renames, Esc goes back to the fields. */
function RenameQuestion({
  from,
  to,
  entryCount,
  onConfirm,
  onBack,
}: {
  from: string;
  to: string;
  entryCount: number;
  onConfirm: () => void;
  onBack: () => void;
}) {
  const { t, i18n } = useTranslation();
  const count = new Intl.NumberFormat(formatLocale(i18n.language === "ar" ? "ar" : "en")).format(
    entryCount,
  );
  const confirm = useFocusOnOpen<HTMLButtonElement>();
  // Focus is on the button, not in a text box: Enter here must not open a list entry below.
  useShortcut("list.open", onConfirm);
  return (
    <div role="alert">
      <p>
        {t("project.form.confirm", { count })}{" "}
        <bdi className="token" dir="ltr">{`#${from} → #${to}`}</bdi>
      </p>
      <p className="entry-panel-help">
        {t("project.form.keepsAlias")} <bdi className="token" dir="ltr">{`#${from}`}</bdi>
      </p>
      <p className="entry-panel-keys">
        <button ref={confirm} type="button" onClick={onConfirm}>
          {t("project.form.rename")} <ActionKeys id="list.open" />
        </button>{" "}
        <button type="button" onClick={onBack}>
          {t("project.form.back")} <ActionKeys id="dialog.close" />
        </button>
      </p>
    </div>
  );
}
