import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EXIT, type Io } from "../io.js";
import { run } from "../main.js";
import { settingsDir } from "./capture.js";

let tmp: string;
let home: string;

beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), "ngz-capture-"));
  home = join(tmp, "home");
});

afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

interface Launched {
  exec: string;
  args: readonly string[];
}

/** Runs `ngz capture` with a fake launcher that records what would have started. */
async function capture(
  options: {
    argv?: string[];
    env?: Record<string, string>;
    platform?: NodeJS.Platform;
    fail?: Error;
  } = {},
) {
  const launched: Launched[] = [];
  const err: string[] = [];
  const io: Io = {
    out: () => {},
    err: (line) => err.push(line),
    cwd: tmp,
    env: options.env ?? {},
    now: () => new Date(),
    platform: options.platform ?? "linux",
    home,
    launch: async (exec, args) => {
      if (options.fail !== undefined) throw options.fail;
      launched.push({ exec, args });
    },
  };
  const code = await run(options.argv ?? ["capture"], io);
  return { code, launched, err: err.join("\n") };
}

async function leaveNote(dir: string, body: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "launch.json"), body, "utf8");
}

describe("ngz capture", () => {
  it("starts the NGZ the note names, with --capture after what it needs", async () => {
    await leaveNote(
      join(home, ".config", "NGZ"),
      JSON.stringify({ exec: "/usr/lib/electron", args: ["/home/m/ngz/packages/desktop"] }),
    );
    const ran = await capture();
    expect(ran.code).toBe(EXIT.ok);
    expect(ran.launched).toEqual([
      { exec: "/usr/lib/electron", args: ["/home/m/ngz/packages/desktop", "--capture"] },
    ]);
  });

  it("uses NGZ_APP over the note", async () => {
    await leaveNote(join(home, ".config", "NGZ"), JSON.stringify({ exec: "/old", args: [] }));
    const ran = await capture({ env: { NGZ_APP: "/opt/NGZ/ngz.AppImage" } });
    expect(ran.launched).toEqual([{ exec: "/opt/NGZ/ngz.AppImage", args: ["--capture"] }]);
  });

  it("says to open NGZ once when it has never left a note", async () => {
    const ran = await capture();
    expect(ran.code).toBe(EXIT.failed);
    expect(ran.err).toContain("NGZ has not been opened on this computer yet");
    expect(ran.err).toContain("[APP_NOT_FOUND]");
    expect(ran.launched).toEqual([]);
  });

  it("refuses a note it can't read, without starting anything", async () => {
    const dir = join(home, ".config", "NGZ");
    for (const body of ["not json", '{"exec":""}', '{"args":[]}']) {
      await leaveNote(dir, body);
      const ran = await capture();
      expect(ran.code).toBe(EXIT.failed);
      expect(ran.err).toContain("is not a note NGZ wrote");
      expect(ran.launched).toEqual([]);
    }
  });

  it("says where it looked when NGZ won't start", async () => {
    await leaveNote(join(home, ".config", "NGZ"), JSON.stringify({ exec: "/gone/ngz", args: [] }));
    const ran = await capture({ fail: new Error("spawn /gone/ngz ENOENT") });
    expect(ran.code).toBe(EXIT.failed);
    expect(ran.err).toContain("could not start NGZ from /gone/ngz");
    expect(ran.err).toContain("[APP_START_FAILED]");
  });

  it("takes no arguments and no --vault", async () => {
    const extra = await capture({ argv: ["capture", "hello"] });
    expect(extra.code).toBe(EXIT.usage);
    const vault = await capture({ argv: ["capture", "--vault", tmp] });
    expect(vault.code).toBe(EXIT.usage);
    expect(vault.err).toContain("--vault does not go with ngz capture");
  });

  it("reads the note from NGZ_USER_DATA_DIR when set, as the app does", async () => {
    const moved = join(tmp, "test-settings");
    await leaveNote(moved, JSON.stringify({ exec: "ngz", args: [] }));
    const ran = await capture({ env: { NGZ_USER_DATA_DIR: moved } });
    expect(ran.launched).toEqual([{ exec: "ngz", args: ["--capture"] }]);
  });
});

describe("settingsDir", () => {
  it("is where Electron keeps NGZ's settings on each system", () => {
    const h = "/h";
    expect(settingsDir({ env: {}, home: h, platform: "linux" })).toBe(join(h, ".config", "NGZ"));
    expect(settingsDir({ env: { XDG_CONFIG_HOME: "/x" }, home: h, platform: "linux" })).toBe(
      join("/x", "NGZ"),
    );
    expect(settingsDir({ env: {}, home: h, platform: "darwin" })).toBe(
      join(h, "Library", "Application Support", "NGZ"),
    );
    expect(settingsDir({ env: { APPDATA: "/a" }, home: h, platform: "win32" })).toBe(
      join("/a", "NGZ"),
    );
    expect(settingsDir({ env: {}, home: h, platform: "win32" })).toBe(
      join(h, "AppData", "Roaming", "NGZ"),
    );
  });
});
