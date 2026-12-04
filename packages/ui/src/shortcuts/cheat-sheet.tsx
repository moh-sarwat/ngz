// The `?` cheat sheet: every action in the registry and the keys in force for it, remaps
// included, grouped by where it works (docs/SPEC.md "Keyboard model"). Key names stay in
// English, as printed on the keys; everything else is translated.
import {
  chordLabels,
  type KeySequence,
  type ShortcutBinding,
  type ShortcutId,
} from "@ngz/contracts";
import { Fragment, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { groupByWhere } from "./shortcut-groups.js";
import { useBinding } from "./shortcuts.js";

/** The keys in force for one action, for a button or a hint. Nothing if it has none. */
export function ActionKeys({ id }: { id: ShortcutId }) {
  const { binding, mac } = useBinding(id);
  return binding === undefined ? null : <Keys sequence={binding.sequence} mac={mac} />;
}

/** One key press or a two-key sequence, as `<kbd>`s. Each key press reads left to right. */
export function Keys({ sequence, mac }: { sequence: KeySequence; mac: boolean }) {
  const { t } = useTranslation();
  return (
    <span className="keys">
      {sequence.map((chord, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a sequence's keys never move.
        <Fragment key={i}>
          {i > 0 ? <span className="keys-then"> {t("shortcuts.sheet.thenWord")} </span> : null}
          <span className="chord" dir="ltr">
            {chordLabels(chord, mac).map((label, j) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a chord's keys never move.
              <Fragment key={j}>
                {j > 0 ? "+" : null}
                <kbd>{label}</kbd>
              </Fragment>
            ))}
          </span>
        </Fragment>
      ))}
    </span>
  );
}

export function CheatSheet({
  bindings,
  mac,
  onClose,
}: {
  bindings: readonly ShortcutBinding[];
  mac: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const closeButton = useRef<HTMLButtonElement>(null);

  // Focus moves into the sheet, and back to where it was when the sheet closes.
  useEffect(() => {
    const before = document.activeElement;
    closeButton.current?.focus();
    return () => {
      if (before instanceof HTMLElement) before.focus();
    };
  }, []);

  const close = bindings.find((b) => b.id === "dialog.close");
  return (
    <div className="sheet-backdrop">
      <section
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cheat-sheet-title"
      >
        <header className="sheet-header">
          <h2 id="cheat-sheet-title">{t("shortcuts.sheet.title")}</h2>
          <button type="button" ref={closeButton} onClick={onClose}>
            {t("shortcuts.sheet.close")}
            {close === undefined ? null : (
              <>
                {" "}
                <Keys sequence={close.sequence} mac={mac} />
              </>
            )}
          </button>
        </header>
        <p className="muted">{t("shortcuts.sheet.layout")}</p>
        {groupByWhere(bindings).map((group) => (
          <section key={group.where} className="sheet-group">
            <h3>{t(`shortcuts.where.${group.where}`)}</h3>
            <dl>
              {group.items.map((b) => (
                <div key={b.id} className="sheet-row">
                  <dt>{t(`shortcuts.actions.${b.id}`)}</dt>
                  <dd>
                    <Keys sequence={b.sequence} mac={mac} />
                    {b.remapped ? (
                      <span className="muted"> {t("shortcuts.sheet.remapped")}</span>
                    ) : null}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </section>
    </div>
  );
}
