// Undo (ADR-0024 §5 and its M1.8c addendum). `Ctrl/Cmd+Z` outside a text box takes back the
// newest list action or edit of this session; the main process keeps the history. A toast
// says what was undone, or why it couldn't be. Only `Del` shows a toast with an Undo button,
// because the entry disappears; the other actions show their change in the row.
import type { NgzErrorCode, UndoneAction } from "@ngz/contracts";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "../api/client.js";
import { errorCode } from "../error-line.js";
import { Keys } from "../shortcuts/cheat-sheet.js";
import { useBinding, useShortcut } from "../shortcuts/shortcuts.js";

/** What the toast says. Kept as data, so it follows a change of language. */
type Toast =
  | { readonly kind: "trashed" }
  | { readonly kind: "undone"; readonly undone: UndoneAction }
  | { readonly kind: "nothing" }
  | { readonly kind: "failed"; readonly code: NgzErrorCode };

/** How long a toast stays, unless the pointer or focus is on it. */
export const TOAST_MS = 8000;

/** Undo failures the toast explains; any other shows its code. */
const EXPLAINED_FAILURES: readonly NgzErrorCode[] = [
  "VAULT_FILE_CHANGED",
  "VAULT_FILE_NOT_FOUND",
  "VAULT_FILE_EXISTS",
];

/** Tells the toast an entry went to the trash. */
const TrashedContext = createContext<(() => void) | undefined>(undefined);

/** Call after a move to the trash, to show the undo toast. Undefined outside `Undo`. */
export function useTrashedToast(): (() => void) | undefined {
  return useContext(TrashedContext);
}

/** Handles `Ctrl/Cmd+Z` for everything inside it, and shows the toast. */
export function Undo({ api, children }: { api: ApiClient; children: ReactNode }) {
  const [toast, setToast] = useState<{ id: number; toast: Toast }>();
  const next = useRef(0);
  const show = useCallback((t: Toast) => {
    next.current += 1;
    setToast({ id: next.current, toast: t });
  }, []);

  const undo = useCallback(() => {
    api.call("entry.undo", {}).then(
      ({ undone }) => show(undone === undefined ? { kind: "nothing" } : { kind: "undone", undone }),
      (error: unknown) => show({ kind: "failed", code: errorCode(error) }),
    );
  }, [api, show]);
  useShortcut("undo", undo);

  const trashed = useCallback(() => show({ kind: "trashed" }), [show]);
  const done = useCallback(
    (id: number) => setToast((now) => (now?.id === id ? undefined : now)),
    [],
  );

  return (
    <TrashedContext.Provider value={trashed}>
      {children}
      <ToastView toast={toast} onUndo={undo} onDone={done} />
    </TrashedContext.Provider>
  );
}

function ToastView({
  toast,
  onUndo,
  onDone,
}: {
  toast: { id: number; toast: Toast } | undefined;
  onUndo: () => void;
  onDone: (id: number) => void;
}) {
  const { t } = useTranslation();
  const { binding, mac } = useBinding("undo");
  const [held, setHeld] = useState(false);
  const id = toast?.id;

  // Each new toast gets the full time; it waits while the pointer or focus is on it.
  useEffect(() => {
    if (id === undefined || held) return;
    const timer = setTimeout(() => onDone(id), TOAST_MS);
    return () => clearTimeout(timer);
  }, [id, held, onDone]);

  // The region stays in the page, so a screen reader reads each new message, politely. A log
  // (messages one after another), not a status: the capture screen keeps the one status line.
  return (
    <div
      className="toast-region"
      role="log"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHeld(false);
      }}
    >
      {toast === undefined ? null : (
        <div className="toast" key={toast.id}>
          <span>{message(t, toast.toast)}</span>
          {toast.toast.kind === "failed" && !EXPLAINED_FAILURES.includes(toast.toast.code) ? (
            <bdi className="error-code">{toast.toast.code}</bdi>
          ) : null}
          {toast.toast.kind === "trashed" ? (
            <button type="button" onClick={onUndo}>
              {t("list.trash.undo")}
              {binding === undefined ? null : (
                <>
                  {" "}
                  <Keys sequence={binding.sequence} mac={mac} />
                </>
              )}
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}

function message(t: (key: string) => string, toast: Toast): string {
  switch (toast.kind) {
    case "trashed":
      return t("list.trash.done");
    case "nothing":
      return t("undo.nothing");
    case "failed":
      return t(`undo.failed.${EXPLAINED_FAILURES.includes(toast.code) ? toast.code : "other"}`);
    case "undone": {
      const { undone } = toast;
      return undone.action === "change"
        ? t(`undo.change.${undone.field}`)
        : t(`undo.${undone.action}`);
    }
  }
}
