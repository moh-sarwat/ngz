// The app's own settings (ADR-0020): one JSON file in the app's settings folder, never in the
// vault, so they stay on this computer. Plain Node, so it is tested without Electron.
import { copyFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { AppSettingsFile, UiLanguage } from "@ngz/contracts";

/**
 * The UI language to show. `NGZ_LANGUAGE` (for testing and review) beats the saved choice,
 * which beats the OS: Arabic when the OS's first preferred language is Arabic, else English.
 */
export function resolveLanguage(
  envValue: string | undefined,
  saved: UiLanguage | undefined,
  systemLanguages: readonly string[],
): UiLanguage {
  const fromEnv = UiLanguage.safeParse(envValue);
  if (fromEnv.success) return fromEnv.data;
  if (saved !== undefined) return saved;
  const first = systemLanguages[0]?.toLowerCase() ?? "";
  return first === "ar" || first.startsWith("ar-") ? "ar" : "en";
}

export class AppSettingsStore {
  /** Set when the file on disk could not be read as settings; it is kept aside before a save. */
  private broken = false;

  constructor(
    private readonly file: string,
    private readonly log: (message: string, error: unknown) => void,
  ) {}

  /** The saved settings. A missing file is empty settings; a broken one is logged and empty. */
  async read(): Promise<AppSettingsFile> {
    let text: string;
    try {
      text = await readFile(this.file, "utf8");
    } catch (error) {
      if (isNotFound(error)) return {};
      throw error;
    }
    try {
      const settings = AppSettingsFile.parse(JSON.parse(text));
      this.broken = false;
      return settings;
    } catch (error) {
      this.log(`the settings file ${this.file} could not be read; using defaults`, error);
      this.broken = true;
      return {};
    }
  }

  /**
   * Saves `changes` over the settings on disk, replacing the file in one step so a crash
   * leaves the old file or the new one, never half of each. A file that could not be read is
   * copied to `<name>.broken` first, so nothing the user had is lost.
   */
  async update(changes: {
    language?: UiLanguage | undefined;
    vault?: string | undefined;
    closeNoteShown?: boolean | undefined;
    gitBackup?: string[] | undefined;
  }): Promise<AppSettingsFile> {
    const next: AppSettingsFile = { ...(await this.read()) };
    if (changes.language !== undefined) next.language = changes.language;
    if (changes.vault !== undefined) next.vault = changes.vault;
    if (changes.closeNoteShown !== undefined) next.closeNoteShown = changes.closeNoteShown;
    if (changes.gitBackup !== undefined) next.gitBackup = changes.gitBackup;
    await mkdir(dirname(this.file), { recursive: true });
    if (this.broken) await copyFile(this.file, `${this.file}.broken`);
    const temp = `${this.file}.${process.pid}.tmp`;
    await writeFile(temp, `${JSON.stringify(next, null, 2)}\n`, "utf8");
    await rename(temp, this.file);
    this.broken = false;
    return next;
  }
}

function isNotFound(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}
