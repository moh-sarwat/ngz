// The app's root. A placeholder until the screens arrive. It asks the main process for the
// app's version, which shows the typed bridge working end to end, or says what failed, with
// the error code. Every string comes from i18next (CLAUDE.md hard rule 7).
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "./api/client.js";
import { type AppInfoLine, loadAppInfoLine } from "./app-info.js";

export function App({ api }: { api: ApiClient | undefined }) {
  const { t } = useTranslation();
  const [line, setLine] = useState<AppInfoLine>();
  useEffect(() => {
    void loadAppInfoLine(api).then(setLine);
  }, [api]);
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
    </main>
  );
}
