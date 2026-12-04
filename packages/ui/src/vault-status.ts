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
