// The hints about a line (CaptureHint) and the warnings about a save (CaptureWarning), in the
// UI's language. Tokens and keys are kept as typed, left to right, inside <bdi>, so a mixed
// Arabic and English line does not scramble (docs/SPEC.md "Arabic and right-to-left text").
import type { CaptureHint, CaptureWarning } from "@ngz/contracts";
import { useTranslation } from "react-i18next";

/** Hints that mean something typed was not understood: the input's border turns dashed. */
export function needsAttention(hints: readonly CaptureHint[]): boolean {
  return hints.some((h) => h.code !== "TYPE_DEFAULTED" && h.code !== "PROJECT_SUGGESTED");
}

function Token({ children }: { children: string }) {
  return (
    <bdi className="token" dir="ltr">
      {children}
    </bdi>
  );
}

function HintText({ hint }: { hint: CaptureHint }) {
  const { t } = useTranslation();
  switch (hint.code) {
    case "PROJECT_SUGGESTED":
      return (
        <>
          {t("capture.hints.PROJECT_SUGGESTED")} <Token>{`#${hint.project}`}</Token>
        </>
      );
    case "TYPE_DEFAULTED":
      return (
        <>
          {t("capture.hints.TYPE_DEFAULTED")} <Token>{`!${hint.type}`}</Token>
        </>
      );
    case "DUE_NO_TYPE":
    case "DUE_NOT_ON_TYPE":
      return (
        <>
          <Token>{hint.raw}</Token> {t(`capture.hints.${hint.code}`)}{" "}
          {hint.dueTypes.length === 0 ? (
            t("capture.hints.dueNone")
          ) : (
            <>
              {t("capture.hints.dueUse")}{" "}
              {hint.dueTypes.map((d, i) => (
                <span key={d.key}>
                  {i > 0 ? ` ${t("capture.hints.or")} ` : null}
                  <Token>{`!${d.letter}`}</Token> <bdi>({d.key})</bdi>
                </span>
              ))}
            </>
          )}
        </>
      );
    default:
      return (
        <>
          <Token>{hint.raw}</Token> {t(`capture.hints.${hint.code}`)}
        </>
      );
  }
}

export function HintList({
  hints,
  warnings = [],
}: {
  hints: readonly CaptureHint[];
  warnings?: readonly CaptureWarning[];
}) {
  const { t } = useTranslation();
  if (hints.length === 0 && warnings.length === 0) return null;
  return (
    <ul className="capture-hints">
      {uniqueKeys(hints, hintKey).map(([key, hint]) => (
        <li key={key}>
          <HintText hint={hint} />
        </li>
      ))}
      {warnings.map((w) => (
        <li key={w.code} className="error">
          {t(`capture.warnings.${w.code}`)}{" "}
          <bdi className="error-code">
            {w.code === "PEOPLE_UNREADABLE" ? w.problem.path : w.message}
          </bdi>
        </li>
      ))}
    </ul>
  );
}

/** Pairs each item with a key; the same hint twice (`#x … #x`) gets `key`, `key~2`. */
function uniqueKeys<T>(items: readonly T[], keyOf: (item: T) => string): Array<[string, T]> {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const base = keyOf(item);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return [n === 1 ? base : `${base}~${n}`, item];
  });
}

function hintKey(hint: CaptureHint): string {
  if (hint.code === "PROJECT_SUGGESTED") return `${hint.code}:${hint.project}`;
  if (hint.code === "TYPE_DEFAULTED") return hint.code;
  return `${hint.code}:${hint.raw}`;
}
