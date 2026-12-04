// Mounts the React app. The renderer has no Node access; it talks to the main process only
// through the typed bridge (api/client.ts).

// First, before any schema is built: see zod-config.ts.
import "./zod-config.js";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { windowApiClient } from "./api/client.js";
import { App } from "./app.js";
import { createI18n, loadLanguage } from "./i18n/i18n.js";
import "./styles.css";

const root = document.getElementById("root");
if (root === null) throw new Error("index.html has no #root element");
const api = windowApiClient();
// The language is known before the first render, so the page never flips from English.
const i18n = createI18n(await loadLanguage(api), document);
createRoot(root).render(
  <StrictMode>
    <I18nextProvider i18n={i18n}>
      <App api={api} />
    </I18nextProvider>
  </StrictMode>,
);
