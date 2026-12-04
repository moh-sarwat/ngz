// The first screen when no vault is open (ADR-0022): open a vault or make a new one, both
// through the system folder dialog. A folder that is not a vault is reported; if it is empty,
// "Make a new vault" becomes "Make a vault here". If the remembered vault could not be
// opened, the screen says why.
import type { NgzErrorCode, VaultStatus } from "@ngz/contracts";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "../api/client.js";
import { ErrorLine, errorCode } from "../error-line.js";
import { ActionKeys } from "../shortcuts/cheat-sheet.js";
import { useShortcut } from "../shortcuts/shortcuts.js";

export function Welcome({
  api,
  status,
  onOpened,
}: {
  api: ApiClient;
  /** `none` or `failed`: why this screen is shown. */
  status: VaultStatus;
  /** A vault is open, with this status; `created` when it is a new one. */
  onOpened: (created: boolean, status: VaultStatus) => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const running = useRef(false); // set at once, so a second key press can't start a second dialog
  const [notVault, setNotVault] = useState<{ path: string; empty: boolean }>();
  const [error, setError] = useState<NgzErrorCode>();
  const createHere = notVault?.empty === true;

  const run = async (step: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await step();
    } catch (e) {
      setError(errorCode(e));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  const open = () =>
    run(async () => {
      const result = await api.call("vault.open", {
        dialogTitle: t("firstRun.welcome.openDialog"),
      });
      if (result.outcome === "opened") onOpened(false, result.status);
      else if (result.outcome === "not-a-vault")
        setNotVault({ path: result.path, empty: result.empty });
    });

  const create = () =>
    run(async () => {
      const result = await api.call("vault.create", {
        folder: createHere ? "last-picked" : "pick",
        dialogTitle: t("firstRun.welcome.createDialog"),
      });
      if (result.outcome === "opened") onOpened(true, result.status);
    });

  useShortcut("vault.open", () => void open());
  useShortcut("vault.create", () => void create());

  return (
    <section className="first-run" aria-labelledby="first-run-title">
      <h1 id="first-run-title">{t("app.name")}</h1>
      <p>{t("firstRun.welcome.intro")}</p>
      {status.state === "failed" ? (
        <div className="warning" role="status">
          <p>
            {t("firstRun.welcome.failed")} <bdi className="path">{status.path}</bdi>
          </p>
          <ErrorLine code={status.code} />
          <p className="muted">{t("firstRun.welcome.failedHelp")}</p>
        </div>
      ) : null}
      {notVault === undefined ? null : (
        <div className="warning" role="status">
          <p>
            {t("firstRun.welcome.notAVault")} <bdi className="path">{notVault.path}</bdi>
          </p>
          <p>
            {notVault.empty ? t("firstRun.welcome.emptyCanCreate") : t("firstRun.welcome.notEmpty")}
          </p>
        </div>
      )}
      <div className="actions">
        <button type="button" className="primary" disabled={busy} onClick={() => void create()}>
          {createHere ? t("firstRun.welcome.createHere") : t("firstRun.welcome.create")}{" "}
          <ActionKeys id="vault.create" />
        </button>
        <button type="button" disabled={busy} onClick={() => void open()}>
          {t("firstRun.welcome.open")} <ActionKeys id="vault.open" />
        </button>
      </div>
      {error === undefined ? null : <ErrorLine code={error} />}
    </section>
  );
}
