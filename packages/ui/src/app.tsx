// The app's root. With no vault open it shows the first run (ADR-0022); with one, the capture
// screen (ADR-0023) under a header with the app's version, which says what failed, with the
// error code. Every string comes from i18next (CLAUDE.md hard rule 7). The shortcut
// provider wraps everything, so every screen can handle keys (ADR-0021); `?` opens the
// cheat sheet over the page.
import type { ShortcutBinding, ShortcutRemapWarning } from "@ngz/contracts";
import { type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "./api/client.js";
import { type AppInfoLine, loadAppInfoLine } from "./app-info.js";
import { CaptureScreen } from "./capture/capture-screen.js";
import { FirstRun } from "./first-run/first-run.js";
import { switchLanguage } from "./i18n/i18n.js";
import { Undo } from "./lists/undo.js";
import { CheatSheet, Keys } from "./shortcuts/cheat-sheet.js";
import {
  isMac,
  ShortcutProvider,
  useResolvedShortcuts,
  useShortcut,
} from "./shortcuts/shortcuts.js";
import { useVaultStatus } from "./vault-status.js";

export function App({ api, mac = isMac() }: { api: ApiClient | undefined; mac?: boolean }) {
  const shortcuts = useResolvedShortcuts(api);
  return (
    <ShortcutProvider bindings={shortcuts.bindings} mac={mac}>
      <Shell api={api} bindings={shortcuts.bindings} warnings={shortcuts.warnings} mac={mac} />
    </ShortcutProvider>
  );
}

function Shell({
  api,
  bindings,
  warnings,
  mac,
}: {
  api: ApiClient | undefined;
  bindings: readonly ShortcutBinding[];
  warnings: readonly ShortcutRemapWarning[];
  mac: boolean;
}) {
  const { i18n } = useTranslation();
  const [sheetOpen, setSheetOpen] = useState(false);
  useShortcut("help.shortcuts", () => setSheetOpen((open) => !open));
  useShortcut("dialog.close", () => setSheetOpen(false), sheetOpen);
  useShortcut(
    "language.switch",
    () => {
      if (api === undefined) return;
      const next = i18n.language === "ar" ? "en" : "ar";
      switchLanguage(api, i18n, next).catch((error: unknown) => console.error(error));
    },
    api !== undefined,
  );

  const [status, setStatus] = useVaultStatus(api);
  // The first run starts when no vault is open, and ends only when its steps are over, so a
  // new vault opening does not cut the projects step short.
  const [firstRun, setFirstRun] = useState(false);
  useEffect(() => {
    if (status !== undefined && (status.state === "none" || status.state === "failed")) {
      setFirstRun(true);
    }
  }, [status]);

  const help = bindings.find((b) => b.id === "help.shortcuts");
  let page: ReactNode = null;
  if (api !== undefined && firstRun && status !== undefined && status.state !== "unknown") {
    page = (
      <FirstRun api={api} status={status} onOpened={setStatus} onDone={() => setFirstRun(false)} />
    );
  } else if (api === undefined || status?.state === "open" || status?.state === "unknown") {
    // Without a bridge, Home says so; with a vault open (or a status that can't be read) it
    // is the app.
    page = <Home api={api} warnings={warnings} vaultOpen={status?.state === "open"} />;
  }
  return (
    <>
      {/* While the sheet is open the page behind it can't be focused or clicked. */}
      <main className="app" inert={sheetOpen}>
        {page}
        {help === undefined ? null : <ShortcutHint help={help} mac={mac} />}
      </main>
      {sheetOpen ? (
        <CheatSheet bindings={bindings} mac={mac} onClose={() => setSheetOpen(false)} />
      ) : null}
    </>
  );
}

/** "Press ? to see every shortcut." */
function ShortcutHint({ help, mac }: { help: ShortcutBinding; mac: boolean }) {
  const { t } = useTranslation();
  return (
    <p className="muted hint">
      {t("shortcuts.sheet.hintBefore")} <Keys sequence={help.sequence} mac={mac} />{" "}
      {t("shortcuts.sheet.hintAfter")}
    </p>
  );
}

function Home({
  api,
  warnings,
  vaultOpen,
}: {
  api: ApiClient | undefined;
  warnings: readonly ShortcutRemapWarning[];
  vaultOpen: boolean;
}) {
  const { t } = useTranslation();
  const [line, setLine] = useState<AppInfoLine>();
  useEffect(() => {
    void loadAppInfoLine(api).then(setLine);
  }, [api]);
  return (
    <>
      <h1>{t("app.name")}</h1>
      {line?.kind === "version" ? (
        <p className="version" dir="ltr">
          {line.version}
        </p>
      ) : null}
      {line?.kind === "error" && line.code === "NO_BRIDGE" ? (
        <p className="error" role="alert">
          {t("appInfo.noBridge")}
        </p>
      ) : null}
      {line?.kind === "error" && line.code !== "NO_BRIDGE" ? (
        <p className="error" role="alert">
          {t("appInfo.failed")} <bdi className="error-code">{line.code}</bdi>
        </p>
      ) : null}
      {warnings.length > 0 ? <RemapWarnings warnings={warnings} /> : null}
      {api !== undefined && vaultOpen ? (
        <Undo api={api}>
          <CaptureScreen api={api} />
        </Undo>
      ) : null}
    </>
  );
}

/** Remaps in ngz.yaml that were not used; each action kept its default key. */
function RemapWarnings({ warnings }: { warnings: readonly ShortcutRemapWarning[] }) {
  const { t } = useTranslation();
  return (
    <section className="warning" role="status">
      <p>{t("shortcuts.warnings.title")}</p>
      <ul>
        {warnings.map((w) => (
          <li key={`${w.action}:${w.keys}`}>
            <bdi className="error-code">
              {w.action}: {w.keys}
            </bdi>{" "}
            {t(`shortcuts.warnings.${w.code}`)}
            {w.code === "KEYS_TAKEN" ? (
              <>
                {" "}
                <bdi className="error-code">{w.takenBy}</bdi>
              </>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
