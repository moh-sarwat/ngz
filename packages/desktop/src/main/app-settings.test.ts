import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppSettingsStore, resolveLanguage } from "./app-settings.js";

describe("resolveLanguage", () => {
  it.each([
    // env, saved, OS languages, expected
    [undefined, undefined, ["en-US"], "en"],
    [undefined, undefined, ["ar-EG", "en-US"], "ar"],
    [undefined, undefined, ["AR"], "ar"],
    [undefined, undefined, ["en-GB", "ar-EG"], "en"],
    [undefined, undefined, ["arn-CL"], "en"], // Mapudungun, not Arabic
    [undefined, undefined, [], "en"],
    [undefined, "ar", ["en-US"], "ar"],
    [undefined, "en", ["ar-EG"], "en"],
    ["ar", "en", ["en-US"], "ar"],
    ["en", "ar", ["ar-EG"], "en"],
    ["fr", "ar", ["en-US"], "ar"], // an unknown NGZ_LANGUAGE is ignored
    ["", undefined, ["ar"], "ar"],
  ] as const)("env %j, saved %j, OS %j → %s", (env, saved, system, expected) => {
    expect(resolveLanguage(env, saved, system)).toBe(expected);
  });
});

describe("AppSettingsStore", () => {
  let dir: string;
  let file: string;
  let log: ReturnType<typeof vi.fn<(message: string, error: unknown) => void>>;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "ngz-settings-"));
    file = join(dir, "settings.json");
    log = vi.fn<(message: string, error: unknown) => void>();
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("reads a missing file as empty settings", async () => {
    expect(await new AppSettingsStore(file, log).read()).toEqual({});
    expect(log).not.toHaveBeenCalled();
  });

  it("saves a choice and reads it back", async () => {
    const store = new AppSettingsStore(join(dir, "new", "settings.json"), log);
    expect(await store.update({ language: "ar" })).toEqual({ language: "ar" });
    expect(await store.read()).toEqual({ language: "ar" });
  });

  it("remembers the vault beside the language", async () => {
    const store = new AppSettingsStore(file, log);
    await store.update({ language: "ar" });
    expect(await store.update({ vault: "/home/me/NGZ" })).toEqual({
      language: "ar",
      vault: "/home/me/NGZ",
    });
  });

  it("remembers the vaults with Git backup on (ADR-0032)", async () => {
    const store = new AppSettingsStore(file, log);
    await store.update({ vault: "/home/me/NGZ" });
    await store.update({ gitBackup: ["/home/me/NGZ"] });
    expect(await store.read()).toEqual({ vault: "/home/me/NGZ", gitBackup: ["/home/me/NGZ"] });
    await store.update({ gitBackup: [] });
    expect(await store.read()).toEqual({ vault: "/home/me/NGZ", gitBackup: [] });
  });

  it("keeps keys it does not know, and fields left out", async () => {
    await writeFile(file, JSON.stringify({ language: "ar", vault: "/somewhere", z: [1] }));
    const store = new AppSettingsStore(file, log);
    await store.update({});
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({
      language: "ar",
      vault: "/somewhere",
      z: [1],
    });
    await store.update({ language: "en" });
    expect(await store.read()).toEqual({ language: "en", vault: "/somewhere", z: [1] });
  });

  it.each([
    ["not JSON", "{ language: ar"],
    ["a wrong value", JSON.stringify({ language: "fr" })],
    ["not an object", "[]"],
  ])("reads %s as empty settings and logs it", async (_label, text) => {
    await writeFile(file, text);
    expect(await new AppSettingsStore(file, log).read()).toEqual({});
    expect(log).toHaveBeenCalledOnce();
  });

  it("keeps a copy of a broken file before saving over it", async () => {
    await writeFile(file, "{ broken");
    const store = new AppSettingsStore(file, log);
    await store.update({ language: "ar" });
    expect(await readFile(`${file}.broken`, "utf8")).toBe("{ broken");
    expect(await store.read()).toEqual({ language: "ar" });
  });

  it("leaves no temporary file behind", async () => {
    await new AppSettingsStore(file, log).update({ language: "en" });
    expect(await readdir(dir)).toEqual(["settings.json"]);
  });
});
