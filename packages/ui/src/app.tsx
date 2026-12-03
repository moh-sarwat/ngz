// The app's root. A placeholder until the screens arrive. It asks the main process for the
// app's version, which shows the typed bridge working end to end, or shows the error code if
// that fails. "NGZ" is the product name, and the version and error codes are identifiers, so
// none needs an i18next key yet (M1.4 adds i18next and translated error messages).
import { useEffect, useState } from "react";
import type { ApiClient } from "./api/client.js";
import { type AppInfoLine, loadAppInfoLine } from "./app-info.js";

export function App({ api }: { api: ApiClient | undefined }) {
  const [line, setLine] = useState<AppInfoLine>();
  useEffect(() => {
    void loadAppInfoLine(api).then(setLine);
  }, [api]);
  return (
    <main className="app">
      <h1>NGZ</h1>
      {line?.kind === "version" ? (
        <p className="version" dir="ltr">
          {line.version}
        </p>
      ) : null}
      {line?.kind === "error" ? (
        <p className="error" role="alert" dir="ltr">
          {line.code}
        </p>
      ) : null}
    </main>
  );
}
