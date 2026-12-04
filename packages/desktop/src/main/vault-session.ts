// The app's one vault (ADR-0022): which folder is open, opening another, making a new one, and
// remembering the choice in the app's settings. The folder always comes from the system folder
// dialog (`pickFolder`), the settings or NGZ_VAULT, never from the page. No Electron here, so
// it is tested with plain Node; index.ts passes in the dialog and the window events.
import { readdir } from "node:fs/promises";
import { resolve } from "node:path";
import {
  type AppSettingsFile,
  NgzError,
  type VaultCreateResult,
  type VaultOpenResult,
  type VaultSource,
  type VaultStatus,
} from "@ngz/contracts";
import { initVault } from "@ngz/core";

/** Files an OS puts in a folder by itself; a folder holding only these counts as empty. */
const OS_FILES = new Set([".DS_Store", ".localized", "desktop.ini", "Thumbs.db"]);

/** The part of the vault service the session manages. */
export interface OpenVault {
  close(): Promise<void>;
}

export interface VaultSessionOptions<V extends OpenVault> {
  readonly settings: {
    read(): Promise<AppSettingsFile>;
    update(changes: { vault?: string }): Promise<AppSettingsFile>;
  };
  /** `NGZ_VAULT`: opened instead of the remembered vault, and not remembered (ADR-0022). */
  readonly envVault: string | undefined;
  /** Shows the system folder dialog; undefined when the user cancels it. */
  readonly pickFolder: (title: string) => Promise<string | undefined>;
  /** Opens the vault in a folder. Throws `VAULT_NOT_FOUND` when it holds no ngz.yaml. */
  readonly openVault: (folder: string) => Promise<V>;
  /** Told each time the status changes. */
  readonly onStatus: (status: VaultStatus) => void;
  readonly log: (message: string, error: unknown) => void;
}

export class VaultSession<V extends OpenVault> {
  private current: V | undefined;
  private state: VaultStatus = { state: "none" };
  /** The folder chosen in the last dialog, for `create("last-picked")`. */
  private lastPicked: string | undefined;
  /** Every step runs after the one before, so two dialogs or opens never overlap. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: VaultSessionOptions<V>) {}

  /** Opens `NGZ_VAULT` if set, else the remembered vault. Never throws: a failure is a status. */
  start(): Promise<VaultStatus> {
    return this.serial(async () => {
      const env = this.options.envVault;
      if (env !== undefined && env !== "") return this.openAtStart(resolve(env), "env");
      let saved: string | undefined;
      try {
        saved = (await this.options.settings.read()).vault;
      } catch (error) {
        this.options.log("reading the app's settings failed", error);
      }
      return saved === undefined ? this.state : this.openAtStart(saved, "settings");
    });
  }

  /** The status once any step under way has finished. */
  status(): Promise<VaultStatus> {
    return this.serial(async () => this.state);
  }

  /** The open vault. Throws `VAULT_NOT_OPEN` when there is none. */
  vault(): Promise<V> {
    return this.serial(async () => {
      if (this.current === undefined) throw new NgzError("VAULT_NOT_OPEN", "no vault is open");
      return this.current;
    });
  }

  /** The open vault now, without waiting; for reads that may answer "none yet". */
  get openNow(): V | undefined {
    return this.current;
  }

  /** Asks for a folder and opens the vault in it. See `vault.open` in the contracts. */
  open(dialogTitle: string): Promise<VaultOpenResult> {
    return this.serial(async () => {
      const folder = await this.pick(dialogTitle);
      if (folder === undefined) return { outcome: "cancelled" };
      try {
        await this.switchTo(folder);
      } catch (error) {
        if (!(error instanceof NgzError && error.code === "VAULT_NOT_FOUND")) throw error;
        return { outcome: "not-a-vault", path: folder, empty: await isEmpty(folder) };
      }
      return { outcome: "opened", status: this.state };
    });
  }

  /** Makes a new vault in an empty folder and opens it. See `vault.create` in the contracts. */
  create(where: "pick" | "last-picked", dialogTitle: string): Promise<VaultCreateResult> {
    return this.serial(async () => {
      const folder = where === "pick" ? await this.pick(dialogTitle) : this.lastPicked;
      if (folder === undefined) {
        if (where === "pick") return { outcome: "cancelled" };
        throw new NgzError("API_INPUT_INVALID", "no folder has been picked yet");
      }
      const names = await folderNames(folder);
      if (names.includes("ngz.yaml")) {
        throw new NgzError("VAULT_FILE_EXISTS", `${folder} is already a vault`);
      }
      if (names.some((name) => !OS_FILES.has(name))) {
        throw new NgzError("VAULT_FOLDER_NOT_EMPTY", `${folder} is not empty`);
      }
      await initVault(folder);
      await this.switchTo(folder);
      return { outcome: "opened", status: this.state };
    });
  }

  /** Closes the open vault, for quitting. */
  close(): Promise<void> {
    return this.serial(async () => {
      const service = this.current;
      this.current = undefined;
      await service?.close();
    });
  }

  private async pick(title: string): Promise<string | undefined> {
    const picked = await this.options.pickFolder(title);
    if (picked === undefined) return undefined;
    this.lastPicked = resolve(picked);
    return this.lastPicked;
  }

  private async openAtStart(folder: string, from: VaultSource): Promise<VaultStatus> {
    try {
      this.current = await this.options.openVault(folder);
      this.setStatus({ state: "open", path: folder, from });
    } catch (error) {
      this.options.log(`could not open the vault at ${folder}`, error);
      const code = error instanceof NgzError ? error.code : "API_FAILED";
      const message = error instanceof Error ? error.message : String(error);
      this.setStatus({ state: "failed", path: folder, from, code, message });
    }
    return this.state;
  }

  /**
   * Opens `folder` and remembers it. The new vault is opened before the old one is closed,
   * so a failure leaves the old one open. The same folder again is not opened twice.
   */
  private async switchTo(folder: string): Promise<void> {
    const same = this.state.state === "open" && this.state.path === folder;
    if (!same) {
      const next = await this.options.openVault(folder);
      const old = this.current;
      this.current = next;
      await old?.close().catch((error: unknown) => {
        this.options.log("closing the previous vault failed", error);
      });
    }
    try {
      await this.options.settings.update({ vault: folder });
    } catch (error) {
      // The vault is open; only remembering it for next time failed.
      this.options.log("saving the vault in the app's settings failed", error);
    }
    this.setStatus({ state: "open", path: folder, from: "settings" });
  }

  private setStatus(status: VaultStatus): void {
    this.state = status;
    this.options.onStatus(status);
  }

  private serial<T>(run: () => Promise<T>): Promise<T> {
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }
}

/** The names in a folder; a folder that does not exist yet has none. */
async function folderNames(folder: string): Promise<string[]> {
  try {
    return await readdir(folder);
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new NgzError("VAULT_READ_FAILED", `could not look inside ${folder}`, { cause });
  }
}

async function isEmpty(folder: string): Promise<boolean> {
  return (await folderNames(folder)).every((name) => OS_FILES.has(name));
}
