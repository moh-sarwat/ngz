// Git backup in the app (ADR-0032, M1.13b). `Ctrl/Cmd+Shift+B`, or its palette command, turns
// backup on or off at once, as the tray checkbox does; a line under the top bar then says what
// happened, or why it couldn't turn on. While commits are failing, a warning there gives Git's
// own words, and goes away when a commit works again.
import type { BackupStatus, NgzErrorCode } from "@ngz/contracts";
import { NgzError } from "@ngz/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "../api/client.js";
import { errorCode } from "../error-line.js";
import { TOAST_MS } from "../lists/undo.js";
import { ActionKeys } from "../shortcuts/cheat-sheet.js";
import { useShortcut } from "../shortcuts/shortcuts.js";

/**
 * The open vault's backup status: undefined until it is read. Kept current through
 * `backup.changed`, which also comes when another vault opens. A read that fails is logged and
 * leaves it undefined, as backup then shows nothing.
 */
export function useBackupStatus(
  api: ApiClient,
  log: (error: unknown) => void = (error) => console.error(error),
): BackupStatus | undefined {
  const [status, setStatus] = useState<BackupStatus>();
  const logRef = useRef(log);
  logRef.current = log;
  useEffect(() => {
    let live = true;
    // An event that comes before the first read's answer is newer: the answer is dropped.
    let heard = false;
    api.call("backup.status", {}).then(
      (s) => {
        if (live && !heard) setStatus(s);
      },
      (error: unknown) => logRef.current(error),
    );
    const stop = api.on("backup.changed", (s) => {
      heard = true;
      if (live) setStatus(s);
    });
    return () => {
      live = false;
      stop();
    };
  }, [api]);
  return status;
}

/** What the line under the top bar says after the key. Kept as data, so it follows a change of language. */
type Notice =
  | { readonly kind: "turningOn" }
  | { readonly kind: "on" }
  | { readonly kind: "off" }
  | { readonly kind: "failed"; readonly code: NgzErrorCode; readonly message: string };

/** Why backup couldn't turn on, explained; any other code is "Something went wrong". */
const EXPLAINED: readonly NgzErrorCode[] = ["GIT_NOT_FOUND", "GIT_NESTED_REPO", "GIT_FAILED"];

/**
 * Handles the backup key, and shows the line it leaves and the failing warning. "On" and "off"
 * go after a few seconds; a failure stays until the key is pressed again or backup turns on
 * another way (the tray).
 */
export function BackupLines({ api }: { api: ApiClient }) {
  const { t } = useTranslation();
  const status = useBackupStatus(api);
  const [notice, setNotice] = useState<{ id: number; notice: Notice }>();
  const next = useRef(0);
  const busy = useRef(false);
  const show = useCallback((n: Notice) => {
    next.current += 1;
    setNotice({ id: next.current, notice: n });
  }, []);

  const toggle = () => {
    // Turning on runs `git init` and a first commit, which can take a moment: a second press
    // meanwhile is ignored.
    if (busy.current) return;
    busy.current = true;
    const on = status?.state !== "on";
    if (on) show({ kind: "turningOn" });
    api
      .call("backup.set", { on })
      .then(
        (s) => show({ kind: s.state === "on" ? "on" : "off" }),
        (error: unknown) =>
          show({
            kind: "failed",
            code: errorCode(error),
            message: error instanceof NgzError ? error.message : "",
          }),
      )
      .finally(() => {
        busy.current = false;
      });
  };
  useShortcut("backup.toggle", toggle);

  // A failure is old news once backup is on.
  const isOn = status?.state === "on";
  useEffect(() => {
    if (isOn) setNotice((now) => (now?.notice.kind === "failed" ? undefined : now));
  }, [isOn]);

  // "On" and "off" are read, then go.
  const id = notice?.id;
  const fades = notice?.notice.kind === "on" || notice?.notice.kind === "off";
  useEffect(() => {
    if (id === undefined || !fades) return;
    const timer = setTimeout(
      () => setNotice((now) => (now?.id === id ? undefined : now)),
      TOAST_MS,
    );
    return () => clearTimeout(timer);
  }, [id, fades]);

  const failure = status?.state === "on" ? status.failure : undefined;
  return (
    <>
      {failure === undefined ? null : (
        <p className="warning backup-failing" role="status">
          {t("backup.failing")} <GitWords code={failure.code} message={failure.message} />{" "}
          {t("backup.turnOff")} <ActionKeys id="backup.toggle" />
        </p>
      )}
      {/* Always in the page, so a screen reader reads each new line, politely. A log, as the
          undo toast is: the capture screen keeps the one status line. */}
      <div className="backup-notice" role="log">
        {notice === undefined ? null : <NoticeText notice={notice.notice} />}
      </div>
    </>
  );
}

function NoticeText({ notice }: { notice: Notice }) {
  const { t } = useTranslation();
  if (notice.kind !== "failed") {
    return (
      <p className={notice.kind === "turningOn" ? "muted" : undefined}>
        {t(`backup.${notice.kind}`)}
      </p>
    );
  }
  const key = EXPLAINED.includes(notice.code) ? notice.code : "other";
  return (
    <p className="error">
      {t("backup.failedTitle")} {t(`backup.failed.${key}`)}{" "}
      <GitWords code={notice.code} message={notice.message} />
    </p>
  );
}

/** Git's own words when Git failed, then the error code, both left to right as written. */
function GitWords({ code, message }: { code: NgzErrorCode; message: string }) {
  const { t } = useTranslation();
  return (
    <>
      {code === "GIT_FAILED" && message !== "" ? (
        <>
          {t("backup.gitSaid")}{" "}
          <bdi className="git-words" dir="ltr">
            {message}
          </bdi>{" "}
        </>
      ) : null}
      {t("errors.codeLabel")} <bdi className="error-code">{code}</bdi>
    </>
  );
}
