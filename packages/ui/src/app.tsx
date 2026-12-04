// The app's root. A placeholder until the screens arrive. It asks the main process for the
// app's version, which shows the typed bridge working end to end, or says what failed, with
// the error code. Every string comes from i18next (CLAUDE.md hard rule 7). The shortcut
// provider wraps everything, so every screen can handle keys (ADR-0021).
import type { ShortcutRemapWarning } from "@ngz/contracts";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "./api/client.js";
import { type AppInfoLine, loadAppInfoLine } from "./app-info.js";
import { switchLanguage } from "./i18n/i18n.js";
import { ShortcutProvider, useResolvedShortcuts, useShortcut } from "./shortcuts/shortcuts.js";

export function App({ api, mac }: { api: ApiClient | undefined; mac?: boolean }) {
  const shortcuts = useResolvedShortcuts(api);
  return (
    <ShortcutProvider bindings={shortcuts.bindings} {...(mac === undefined ? {} : { mac })}>
      <Home api={api} warnings={shortcuts.warnings} />
    </ShortcutProvider>
  );
}

function Home({
  api,
  warnings,
}: {
  api: ApiClient | undefined;
  warnings: readonly ShortcutRemapWarning[];
}) {
  const { t, i18n } = useTranslation();
  const [line, setLine] = useState<AppInfoLine>();
  useEffect(() => {
    void loadAppInfoLine(api).then(setLine);
  }, [api]);
  useShortcut(
    "language.switch",
    () => {
      if (api === undefined) return;
      const next = i18n.language === "ar" ? "en" : "ar";
      switchLanguage(api, i18n, next).catch((error: unknown) => console.error(error));
    },
    api !== undefined,
  );
  return (
    <main className="app">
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
    </main>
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
