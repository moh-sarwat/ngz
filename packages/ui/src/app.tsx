// The app's root. With no vault open it shows the first run (ADR-0022); with one, the capture
// screen (ADR-0023), a project's (ADR-0025), the timeline (ADR-0026), search, the Inbox or
// Problems (ADR-0028) under a header with the app's version, which
// says what failed, with the error code. `Ctrl/Cmd+K` opens the command palette over any of them. Every string comes from i18next (CLAUDE.md hard rule 7). The shortcut
// provider wraps everything, so every screen can handle keys (ADR-0021); `?` opens the
// cheat sheet over the page.
import type { ShortcutBinding, ShortcutRemapWarning } from "@ngz/contracts";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "./api/client.js";
import { type AppInfoLine, loadAppInfoLine } from "./app-info.js";
import { BackupLines } from "./backup/backup-lines.js";
import { CaptureScreen } from "./capture/capture-screen.js";
import { FirstRun } from "./first-run/first-run.js";
import { switchLanguage } from "./i18n/i18n.js";
import { InboxScreen } from "./inbox/inbox-screen.js";
import { Undo } from "./lists/undo.js";
import { OpenBoxProvider } from "./open-box.js";
import { Palette } from "./palette/palette.js";
import { ProblemsScreen } from "./problems/problems-screen.js";
import { ProjectPicker } from "./project/project-picker.js";
import { ProjectScreen } from "./project/project-screen.js";
import { SearchScreen } from "./search/search-screen.js";
import { ActionKeys, CheatSheet, Keys } from "./shortcuts/cheat-sheet.js";
import {
  isMac,
  ShortcutProvider,
  useBinding,
  useResolvedShortcuts,
  useShortcut,
} from "./shortcuts/shortcuts.js";
import { type TimelineOrder, TimelineScreen } from "./timeline/timeline-screen.js";
import { useVaultCounts, useVaultStatus } from "./vault-status.js";

export function App({ api, mac = isMac() }: { api: ApiClient | undefined; mac?: boolean }) {
  const shortcuts = useResolvedShortcuts(api);
  return (
    <ShortcutProvider bindings={shortcuts.bindings} mac={mac}>
      <Shell
        api={api}
        bindings={shortcuts.bindings}
        warnings={shortcuts.warnings}
        quickTaken={shortcuts.quickCaptureTaken}
        mac={mac}
      />
    </ShortcutProvider>
  );
}

function Shell({
  api,
  bindings,
  warnings,
  quickTaken,
  mac,
}: {
  api: ApiClient | undefined;
  bindings: readonly ShortcutBinding[];
  warnings: readonly ShortcutRemapWarning[];
  /** The quick-capture key is held by another app (ADR-0029). */
  quickTaken: boolean;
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
  // Closing the window only hides NGZ in the tray (ADR-0029), so `Mod+Q` quits it.
  useShortcut(
    "app.quit",
    () => {
      api?.call("app.quit", {}).catch((error: unknown) => console.error(error));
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
    page = (
      <Home
        api={api}
        warnings={warnings}
        quickTaken={quickTaken}
        vaultOpen={status?.state === "open"}
        sheetOpen={sheetOpen}
      />
    );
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
  quickTaken,
  vaultOpen,
  sheetOpen,
}: {
  api: ApiClient | undefined;
  warnings: readonly ShortcutRemapWarning[];
  quickTaken: boolean;
  vaultOpen: boolean;
  /** The cheat sheet is over the page: the palette can't open behind it. */
  sheetOpen: boolean;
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
      {quickTaken ? <QuickKeyTaken /> : null}
      {api !== undefined && vaultOpen ? <Screens api={api} sheetOpen={sheetOpen} /> : null}
    </>
  );
}

/**
 * Where the app is: capture, with an entry to open if `e` brought us here, a project, the
 * timeline, search, the Inbox or Problems.
 */
type Screen =
  | { kind: "capture"; editPath?: string }
  | { kind: "project"; slug: string }
  | { kind: "timeline" }
  | { kind: "search" }
  | { kind: "inbox" }
  | { kind: "problems" };

/**
 * The screens of an open vault (ADR-0025 §7, §8): `g c` goes to capture, `g p` opens the
 * picker over whichever screen is shown, `g t` goes to the timeline (ADR-0026), `/` to search
 * (ADR-0028), `g i` to the Inbox and `g x` to Problems (ADR-0028 §2, §3). The top bar
 * counts the Inbox while entries wait there, and shows Problems only while there are any.
 * Text typed and not saved in the capture input, the timeline's order and filter,
 * and the search text are kept while another screen is shown. `Ctrl/Cmd+K` opens the palette
 * (ADR-0028 §4), and closes it again. Under the top bar, `Ctrl/Cmd+Shift+B` turns Git backup
 * on or off and says so, and a warning shows while backup commits are failing (ADR-0032).
 */
function Screens({ api, sheetOpen }: { api: ApiClient; sheetOpen: boolean }) {
  const { t } = useTranslation();
  const [screen, setScreen] = useState<Screen>({ kind: "capture" });
  const [picking, setPicking] = useState<false | "find" | "add">(false);
  const [palette, setPalette] = useState(false);
  const [order, setOrder] = useState<TimelineOrder>("happened");
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  const draft = useRef("");
  // Another vault: its projects are not this one's.
  useEffect(
    () =>
      api.on("vault.switched", () => {
        setScreen({ kind: "capture" });
        setFilter("");
        setQuery("");
      }),
    [api],
  );
  // Always handled, so the palette lists it even when it opens over the picker; with the
  // picker already open, `g p` leaves it as it is.
  useShortcut("go.project", () => setPicking((p) => (p === false ? "find" : p)));
  // Boxes open on the screen (an entry's, the status box, a project form): the palette waits
  // until they close, so nothing typed in them is lost (ADR-0028 §19).
  const openBoxes = useRef(0);
  const togglePalette = () => {
    if (palette) {
      setPalette(false);
      return;
    }
    if (openBoxes.current > 0) return;
    setPicking(false);
    setPalette(true);
  };
  useShortcut("palette.open", togglePalette, !sheetOpen);
  // On the capture screen, `g c` is its own: it puts the cursor in the input.
  useShortcut("go.capture", () => setScreen({ kind: "capture" }), screen.kind !== "capture");
  useShortcut("go.timeline", () => setScreen({ kind: "timeline" }), screen.kind !== "timeline");
  // On the search screen, `/` is its own: it puts the cursor in the box.
  useShortcut("search.open", () => setScreen({ kind: "search" }), screen.kind !== "search");
  useShortcut("go.inbox", () => setScreen({ kind: "inbox" }), screen.kind !== "inbox");
  useShortcut("go.problems", () => setScreen({ kind: "problems" }), screen.kind !== "problems");
  const counts = useVaultCounts(api);
  const edit = (entry: { path: string }) => setScreen({ kind: "capture", editPath: entry.path });
  return (
    <Undo api={api}>
      <OpenBoxProvider count={openBoxes}>
        {/* Every screen shows the way to the others, with their keys (ADR-0025 §8). */}
        <nav className="screen-nav" aria-label={t("nav.label")}>
          <button type="button" onClick={togglePalette}>
            {t("nav.palette")} <ActionKeys id="palette.open" />
          </button>
          <button
            type="button"
            aria-current={screen.kind === "capture" ? "page" : undefined}
            onClick={() => setScreen({ kind: "capture" })}
          >
            {t("nav.capture")} <ActionKeys id="go.capture" />
          </button>
          <button
            type="button"
            aria-current={screen.kind === "project" ? "page" : undefined}
            onClick={() => setPicking("find")}
          >
            {t("nav.projects")} <ActionKeys id="go.project" />
          </button>
          <button
            type="button"
            aria-current={screen.kind === "timeline" ? "page" : undefined}
            onClick={() => setScreen({ kind: "timeline" })}
          >
            {t("nav.timeline")} <ActionKeys id="go.timeline" />
          </button>
          <button
            type="button"
            aria-current={screen.kind === "search" ? "page" : undefined}
            onClick={() => setScreen({ kind: "search" })}
          >
            {t("nav.search")} <ActionKeys id="search.open" />
          </button>
          <button
            type="button"
            aria-current={screen.kind === "inbox" ? "page" : undefined}
            onClick={() => setScreen({ kind: "inbox" })}
          >
            {t("nav.inbox")}
            {counts.inbox > 0 ? (
              <>
                {" "}
                <span className="nav-count">{t("nav.inboxCount", { n: counts.inbox })}</span>
              </>
            ) : null}{" "}
            <ActionKeys id="go.inbox" />
          </button>
          {counts.problems > 0 || screen.kind === "problems" ? (
            <button
              type="button"
              className={counts.problems > 0 ? "nav-warning" : undefined}
              aria-current={screen.kind === "problems" ? "page" : undefined}
              onClick={() => setScreen({ kind: "problems" })}
            >
              {t("nav.problems")} {counts.problems} <ActionKeys id="go.problems" />
            </button>
          ) : null}
        </nav>
        <BackupLines api={api} />
        {screen.kind === "capture" ? (
          <CaptureScreen
            // A new entry to open is a new arrival.
            key={screen.editPath ?? ""}
            api={api}
            draft={draft.current}
            onDraftChange={(text) => {
              draft.current = text;
            }}
            editPath={screen.editPath}
          />
        ) : screen.kind === "project" ? (
          <ProjectScreen
            key={screen.slug}
            api={api}
            slug={screen.slug}
            onEdit={edit}
            onRenamed={(slug) => setScreen({ kind: "project", slug })}
          />
        ) : screen.kind === "search" ? (
          <SearchScreen api={api} query={query} onQueryChange={setQuery} onEdit={edit} />
        ) : screen.kind === "inbox" ? (
          <InboxScreen api={api} onEdit={edit} />
        ) : screen.kind === "problems" ? (
          <ProblemsScreen api={api} />
        ) : (
          <TimelineScreen
            api={api}
            order={order}
            onOrderChange={setOrder}
            filter={filter}
            onFilterChange={setFilter}
            onEdit={edit}
          />
        )}
        {picking !== false ? (
          <ProjectPicker
            api={api}
            startAdding={picking === "add"}
            onPick={(slug) => {
              setPicking(false);
              setScreen({ kind: "project", slug });
            }}
            onClose={() => setPicking(false)}
          />
        ) : null}
        {palette ? (
          <Palette
            api={api}
            onProject={(slug) => setScreen({ kind: "project", slug })}
            onNewProject={() => setPicking("add")}
            onSearch={(text) => {
              setQuery(text);
              setScreen({ kind: "search" });
            }}
            onClose={() => setPalette(false)}
          />
        ) : null}
      </OpenBoxProvider>
    </Undo>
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

/** The quick-capture key could not be held: another app or the system has it (ADR-0029). */
function QuickKeyTaken() {
  const { t } = useTranslation();
  const { binding } = useBinding("capture.quick");
  return (
    <p className="warning" role="status">
      {t("shortcuts.warnings.quickTaken")}{" "}
      <bdi className="error-code" dir="ltr">
        {binding?.keys}
      </bdi>
    </p>
  );
}
