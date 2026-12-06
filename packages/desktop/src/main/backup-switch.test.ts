import { type AppSettingsFile, type BackupStatus, NgzError } from "@ngz/contracts";
import { describe, expect, it, vi } from "vitest";
import { BackupSwitch, type VaultBackup } from "./backup-switch.js";

/** A stand-in for GitBackup that records what it was asked to do. */
function fakeBackup(vault: string, report: (status: BackupStatus) => void) {
  let on = false;
  const status = (): BackupStatus => (on ? { state: "on" } : { state: "off" });
  const backup = {
    vault,
    status,
    turnOn: vi.fn(async () => {
      if (vault.includes("nested")) throw new NgzError("GIT_NESTED_REPO", "nested");
      on = true;
      report(status());
      return status();
    }),
    resume: vi.fn(async () => {
      on = true;
      report(status());
      return status();
    }),
    turnOff: vi.fn(() => {
      on = false;
      return status();
    }),
    changed: vi.fn(),
    close: vi.fn(async () => {}),
  } satisfies VaultBackup;
  return backup;
}

function setup(saved: AppSettingsFile = {}) {
  let file: AppSettingsFile = { ...saved };
  const settings = {
    read: vi.fn(async () => file),
    update: vi.fn(async (changes: { gitBackup?: string[] }) => {
      file = { ...file, ...changes };
      return file;
    }),
  };
  const made: ReturnType<typeof fakeBackup>[] = [];
  const onStatus = vi.fn<(status: BackupStatus) => void>();
  const backups = new BackupSwitch({
    settings,
    make: (vault, report) => {
      const backup = fakeBackup(vault, report);
      made.push(backup);
      return backup;
    },
    onStatus,
    log: vi.fn(),
  });
  return { backups, settings, made, onStatus, file: () => file };
}

describe("BackupSwitch", () => {
  it("is off with no vault open, and refuses to turn on", async () => {
    const { backups } = setup();
    expect(backups.status()).toEqual({ state: "off" });
    await expect(backups.set(true)).rejects.toMatchObject({ code: "VAULT_NOT_OPEN" });
  });

  it("turning on is remembered for that vault, and turning off forgets it", async () => {
    const { backups, file, onStatus } = setup({ gitBackup: ["/other"] });
    await backups.vaultOpened("/v");
    expect(await backups.set(true)).toEqual({ state: "on" });
    expect(file().gitBackup).toEqual(["/other", "/v"]);
    expect(onStatus).toHaveBeenLastCalledWith({ state: "on" });
    expect(await backups.set(false)).toEqual({ state: "off" });
    expect(file().gitBackup).toEqual(["/other"]);
  });

  it("resumes backup when a vault it was on for opens", async () => {
    const { backups, made } = setup({ gitBackup: ["/v"] });
    await backups.vaultOpened("/v");
    expect(made[0]?.resume).toHaveBeenCalledOnce();
    expect(backups.status()).toEqual({ state: "on" });
  });

  it("leaves a vault off that was not turned on", async () => {
    const { backups, made, onStatus } = setup({ gitBackup: ["/other"] });
    await backups.vaultOpened("/v");
    expect(made[0]?.resume).not.toHaveBeenCalled();
    expect(onStatus).toHaveBeenLastCalledWith({ state: "off" });
  });

  it("closes the old vault's backup when another opens, and passes changes to the new one", async () => {
    const { backups, made } = setup();
    await backups.vaultOpened("/a");
    await backups.vaultOpened("/a"); // the same vault again: nothing new
    await backups.vaultOpened("/b");
    expect(made.map((b) => b.vault)).toEqual(["/a", "/b"]);
    expect(made[0]?.close).toHaveBeenCalledOnce();
    backups.changed();
    expect(made[1]?.changed).toHaveBeenCalledOnce();
    expect(made[0]?.changed).not.toHaveBeenCalled();
  });

  it("keeps the setting off when turning on fails", async () => {
    const { backups, settings } = setup();
    await backups.vaultOpened("/nested");
    await expect(backups.set(true)).rejects.toMatchObject({ code: "GIT_NESTED_REPO" });
    expect(settings.update).not.toHaveBeenCalled();
    expect(backups.status()).toEqual({ state: "off" });
  });

  it("closes the backup on quit, and is off after", async () => {
    const { backups, made } = setup();
    await backups.vaultOpened("/v");
    await backups.close();
    expect(made[0]?.close).toHaveBeenCalledOnce();
    expect(backups.status()).toEqual({ state: "off" });
  });
});
