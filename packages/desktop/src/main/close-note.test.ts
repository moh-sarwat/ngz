import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppSettingsStore } from "./app-settings.js";
import { closeNoteOnce, type NoteDialog } from "./close-note.js";
import { mainText } from "./main-i18n.js";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "ngz-note-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function setup(pressed = 0) {
  const settings = new AppSettingsStore(join(dir, "settings.json"), vi.fn());
  const dialog: NoteDialog = { show: vi.fn(async () => pressed) };
  const log = vi.fn();
  const run = () =>
    closeNoteOnce({
      settings,
      dialog,
      t: mainText("en"),
      quickKey: "Ctrl+Alt+N",
      quitKey: "Ctrl+Q",
      log,
    });
  return { settings, dialog, log, run };
}

describe("closeNoteOnce", () => {
  it("shows the note the first time only, with the keys in it", async () => {
    const { dialog, settings, run } = setup();
    expect(await run()).toBe("keep");
    expect(dialog.show).toHaveBeenCalledOnce();
    expect(dialog.show).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "NGZ is still running",
        message: expect.stringContaining("Ctrl+Alt+N"),
        detail: expect.stringContaining("Ctrl+Q"),
        buttons: ["OK", "Quit NGZ"],
      }),
    );
    expect((await settings.read()).closeNoteShown).toBe(true);
    expect(await run()).toBe("keep");
    expect(dialog.show).toHaveBeenCalledOnce();
  });

  it("quits when Quit is pressed", async () => {
    expect(await setup(1).run()).toBe("quit");
  });

  it("still shows the note when the setting can't be saved, and logs why", async () => {
    const { settings, dialog, log, run } = setup();
    vi.spyOn(settings, "update").mockRejectedValue(new Error("disk full"));
    expect(await run()).toBe("keep");
    expect(dialog.show).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledOnce();
  });
});
