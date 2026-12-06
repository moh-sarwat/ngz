import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LAUNCH_NOTE_FILE, LaunchNote } from "@ngz/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { secondLaunchWantsCapture, wantsCapture, writeLaunchNote } from "./launch-note.js";

let tmp: string;

beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), "ngz-launch-"));
});

afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe("writeLaunchNote", () => {
  it("writes where NGZ runs from, in a form the contract reads back", async () => {
    const dir = join(tmp, "NGZ");
    await writeLaunchNote(dir, { exec: "/opt/NGZ/ngz", args: [] });
    const note = LaunchNote.parse(JSON.parse(await readFile(join(dir, LAUNCH_NOTE_FILE), "utf8")));
    expect(note).toEqual({ exec: "/opt/NGZ/ngz", args: [] });
  });

  it("replaces the last note whole and leaves no temp file", async () => {
    await writeFile(join(tmp, LAUNCH_NOTE_FILE), '{"exec":"old","args":[]}', "utf8");
    await writeLaunchNote(tmp, { exec: "C:\\NGZ\\electron.exe", args: ["C:\\code\\ngz app"] });
    const note = JSON.parse(await readFile(join(tmp, LAUNCH_NOTE_FILE), "utf8"));
    expect(note).toEqual({ exec: "C:\\NGZ\\electron.exe", args: ["C:\\code\\ngz app"] });
    expect(await readdir(tmp)).toEqual([LAUNCH_NOTE_FILE]);
  });
});

describe("wantsCapture", () => {
  it("is true only when --capture is on the command line", () => {
    expect(wantsCapture(["/opt/NGZ/ngz", "--capture"])).toBe(true);
    expect(wantsCapture(["electron.exe", "C:\\app", "--capture"])).toBe(true);
    expect(wantsCapture(["/opt/NGZ/ngz"])).toBe(false);
    expect(wantsCapture(["/opt/NGZ/ngz", "--hidden"])).toBe(false);
  });
});

describe("secondLaunchWantsCapture", () => {
  it("trusts what the launch said, and its command line too", () => {
    expect(secondLaunchWantsCapture(["ngz"], { capture: true })).toBe(true);
    expect(secondLaunchWantsCapture(["ngz", "--capture"], undefined)).toBe(true);
    expect(secondLaunchWantsCapture(["ngz"], { capture: false })).toBe(false);
    expect(secondLaunchWantsCapture(["ngz"], undefined)).toBe(false);
    expect(secondLaunchWantsCapture(["ngz"], { capture: "yes" })).toBe(false);
    expect(secondLaunchWantsCapture(["ngz"], null)).toBe(false);
  });
});
