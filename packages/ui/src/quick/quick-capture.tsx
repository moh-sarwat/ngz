// The quick-capture window's page (ADR-0029): the capture input alone, opened by a key from
// any app. `Enter` saves; a short "Saved to #project" shows, then the window closes. When the
// result has something to read (a token NGZ couldn't use, a file not updated) it stays until
// `Esc`. `Esc` before saving cancels. Clicking elsewhere hides the window and keeps the text;
// a save or a cancel starts the next one empty.
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "../api/client.js";
import { CaptureScreen } from "../capture/capture-screen.js";
import { loadLanguage } from "../i18n/i18n.js";
import { ActionKeys } from "../shortcuts/cheat-sheet.js";
import { isMac, ShortcutProvider, useResolvedShortcuts } from "../shortcuts/shortcuts.js";

/** How long "Saved to #project" shows before the window closes. */
export const QUICK_CLOSE_MS = 600;

export function QuickCapture({ api, mac = isMac() }: { api: ApiClient; mac?: boolean }) {
  const shortcuts = useResolvedShortcuts(api);
  return (
    <ShortcutProvider bindings={shortcuts.bindings} mac={mac}>
      <QuickPanel api={api} />
    </ShortcutProvider>
  );
}

function QuickPanel({ api }: { api: ApiClient }) {
  const { t, i18n } = useTranslation();
  // Each save or cancel starts a new, empty input.
  const [round, setRound] = useState(0);
  const [lingering, setLingering] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const timer = useRef<number>(undefined);

  useEffect(() => {
    document.title = t("quick.title");
  }, [t]);

  const stopTimer = () => window.clearTimeout(timer.current);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const close = () => {
    stopTimer();
    setLingering(false);
    setRound((r) => r + 1);
    api.call("quick.close", {}).catch((error: unknown) => console.error(error));
  };

  // Shown again: the language may have changed in the main window, and the cursor goes back
  // into the input.
  useEffect(
    () =>
      api.on("quick.shown", () => {
        panel.current?.querySelector("textarea")?.focus();
        void loadLanguage(api).then((language) => {
          if (language !== i18n.language) void i18n.changeLanguage(language);
        });
      }),
    [api, i18n],
  );

  // The window is as tall as what it shows: suggestions, chips and hints come and go.
  useEffect(() => {
    const el = panel.current;
    if (el === null || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const height = Math.ceil(el.getBoundingClientRect().height);
      if (height > 0) api.call("quick.fit", { height }).catch((e: unknown) => console.error(e));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [api]);

  return (
    <div ref={panel} className="quick">
      <CaptureScreen
        key={round}
        api={api}
        onDraftChange={(text) => {
          // Typing again after a save keeps the window open.
          if (text !== "") stopTimer();
        }}
        quick={{
          onSaved: (attention) => {
            if (attention) setLingering(true);
            else timer.current = window.setTimeout(close, QUICK_CLOSE_MS);
          },
          onCancel: close,
        }}
      />
      <p className="muted quick-keys">
        {t("quick.save")} <ActionKeys id="entry.save" /> ·{" "}
        {t(lingering ? "quick.close" : "quick.cancel")} <ActionKeys id="input.leave" />
      </p>
    </div>
  );
}
