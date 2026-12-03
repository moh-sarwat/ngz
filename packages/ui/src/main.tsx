// Mounts the React app. The renderer has no Node access; it talks to the main process only
// through the typed bridge (api/client.ts).

// First, before any schema is built: see zod-config.ts.
import "./zod-config.js";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { windowApiClient } from "./api/client.js";
import { App } from "./app.js";
import "./styles.css";

const root = document.getElementById("root");
if (root === null) throw new Error("index.html has no #root element");
createRoot(root).render(
  <StrictMode>
    <App api={windowApiClient()} />
  </StrictMode>,
);
