// Git backup across vaults (ADR-0032): one GitBackup for the open vault, made again when
// another opens, and the list of vaults with backup on kept in the app's settings. No
// Electron here, so it is tested with plain Node; index.ts connects it to the vault session.
import { type AppSettingsFile, type BackupStatus, NgzError } from "@ngz/contracts";

/** The part of GitBackup this switch uses. */
export interface VaultBackup {
  readonly vault: string;
  status(): BackupStatus;
  turnOn(): Promise<BackupStatus>;
  resume(): Promise<BackupStatus>;
  turnOff(): BackupStatus;
  changed(): void;
  close(): Promise<void>;
}

export interface BackupSwitchOptions {
  readonly settings: {
    read(): Promise<AppSettingsFile>;
    update(changes: { gitBackup?: string[] }): Promise<AppSettingsFile>;
  };
  /** Makes the backup for a vault; it reports through `onStatus`. */
  readonly make: (vault: string, onStatus: (status: BackupStatus) => void) => VaultBackup;
  /** Told each time the status changes, also when a vault opens or closes. */
  readonly onStatus: (status: BackupStatus) => void;
  readonly log: (message: string, error: unknown) => void;
}

export class BackupSwitch {
  private current: VaultBackup | undefined;
  /** Opening, switching and closing run one after the other. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: BackupSwitchOptions) {}

  /** The open vault's backup now; `off` with no vault open. */
  status(): BackupStatus {
    return this.current?.status() ?? { state: "off" };
  }

  /**
   * The open vault is now `vault` (undefined for none). The old vault's backup closes first,
   * committing what was waiting. Backup turns on again if it was on for this vault.
   */
  vaultOpened(vault: string | undefined): Promise<void> {
    return this.serial(async () => {
      if (this.current?.vault === vault) return;
      await this.closeCurrent();
      if (vault === undefined) {
        this.options.onStatus(this.status());
        return;
      }
      const backup = this.options.make(vault, (status) => {
        if (this.current === backup) this.options.onStatus(status);
      });
      this.current = backup;
      if ((await this.savedVaults()).includes(vault)) await backup.resume();
      else this.options.onStatus(backup.status());
    });
  }

  /** Something in the open vault changed. */
  changed(): void {
    this.current?.changed();
  }

  /** Turns backup on or off for the open vault, and remembers it. */
  set(on: boolean): Promise<BackupStatus> {
    return this.serial(async () => {
      const backup = this.current;
      if (backup === undefined) throw new NgzError("VAULT_NOT_OPEN", "no vault is open");
      const status = on ? await backup.turnOn() : backup.turnOff();
      const saved = (await this.savedVaults()).filter((v) => v !== backup.vault);
      try {
        await this.options.settings.update({ gitBackup: on ? [...saved, backup.vault] : saved });
      } catch (error) {
        // Backup is on (or off) now; only remembering it for next time failed.
        this.options.log("saving the git backup setting failed", error);
      }
      return status;
    });
  }

  /** Closes the backup, for quitting: a commit that was waiting runs first. */
  close(): Promise<void> {
    return this.serial(() => this.closeCurrent());
  }

  private async closeCurrent(): Promise<void> {
    const backup = this.current;
    this.current = undefined;
    await backup?.close().catch((error: unknown) => {
      this.options.log("closing the git backup failed", error);
    });
  }

  private async savedVaults(): Promise<string[]> {
    try {
      return (await this.options.settings.read()).gitBackup ?? [];
    } catch (error) {
      this.options.log("reading the git backup setting failed", error);
      return [];
    }
  }

  private serial<T>(run: () => Promise<T>): Promise<T> {
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }
}
