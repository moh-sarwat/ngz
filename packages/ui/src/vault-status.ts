// Which vault the app has open, kept current through `vault.switched` (ADR-0022).
import type { VaultStatus } from "@ngz/contracts";
import { useEffect, useRef, useState } from "react";
import type { ApiClient } from "./api/client.js";

/**
 * The vault status: undefined while it loads, `unknown` when it can't be read (the page then
 * shows the app as before, which says what failed). The setter is for a status a call returned,
 * so the page need not wait for the event.
 */
export type LoadedVaultStatus = VaultStatus | { readonly state: "unknown" };

export function useVaultStatus(
  api: ApiClient | undefined,
  log: (error: unknown) => void = (error) => console.error(error),
): [LoadedVaultStatus | undefined, (status: VaultStatus) => void] {
  const [status, setStatus] = useState<LoadedVaultStatus>();
  const logRef = useRef(log);
  logRef.current = log;
  useEffect(() => {
    if (api === undefined) return;
    let live = true;
    api.call("vault.status", {}).then(
      (s) => {
        if (live) setStatus(s);
      },
      (error: unknown) => {
        logRef.current(error);
        if (live) setStatus({ state: "unknown" });
      },
    );
    const stop = api.on("vault.switched", (s) => {
      if (live) setStatus(s);
    });
    return () => {
      live = false;
      stop();
    };
  }, [api]);
  return [status, setStatus];
}

/** How many entries wait in the Inbox, and how many Problems the vault has. */
export interface VaultCounts {
  readonly inbox: number;
  readonly problems: number;
}

const NO_COUNTS: VaultCounts = { inbox: 0, problems: 0 };

/**
 * The top bar's counts (ADR-0028 §2, §3), read again whenever the vault changes or another
 * opens. Only the answer to the latest read is kept. A read that fails is logged and the
 * counts shown before stay, as the screens themselves say what failed.
 */
export function useVaultCounts(
  api: ApiClient,
  log: (error: unknown) => void = (error) => console.error(error),
): VaultCounts {
  const [counts, setCounts] = useState<VaultCounts>(NO_COUNTS);
  const logRef = useRef(log);
  logRef.current = log;
  useEffect(() => {
    let latest = 0;
    let live = true;
    const read = () => {
      const asked = ++latest;
      api.call("vault.counts", {}).then(
        (c) => {
          if (live && asked === latest) setCounts(c);
        },
        (error: unknown) => logRef.current(error),
      );
    };
    read();
    const stopChanged = api.on("vault.changed", read);
    const stopSwitched = api.on("vault.switched", () => {
      setCounts(NO_COUNTS);
      read();
    });
    return () => {
      live = false;
      stopChanged();
      stopSwitched();
    };
  }, [api]);
  return counts;
}
