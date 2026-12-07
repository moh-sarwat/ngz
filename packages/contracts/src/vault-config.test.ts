import { describe, expect, it } from "vitest";
import { DEFAULT_VAULT_CONFIG, resolveVaultConfig, VaultConfig } from "./vault-config.js";

const full = {
  format: 1,
  locale: { date_order: "MDY", week_start: "monday" },
  ai: { enabled: false, model: "example-model", idle_unload_minutes: 5 },
  status_rules: { blocked_after_days: 3, stale_after_days: 30 },
  shortcuts: { "capture.open": "Ctrl+Alt+N" },
};

function issues(input: unknown): string[] {
  const result = VaultConfig.safeParse(input);
  return result.success ? [] : result.error.issues.map((i) => i.path.join("."));
}

describe("VaultConfig", () => {
  it("accepts a full config", () => {
    expect(issues(full)).toEqual([]);
  });

  it("accepts just the format; everything else has a default", () => {
    expect(issues({ format: 1 })).toEqual([]);
  });

  it("requires format", () => {
    expect(issues({})).toEqual(["format"]);
  });

  it("accepts format 2, the current one", () => {
    expect(issues({ format: 2 })).toEqual([]);
  });

  it.each([3, 0, 1.5, "2"])("rejects format %j", (format) => {
    expect(issues({ format })).toEqual(["format"]);
  });

  it.each([
    ["locale.date_order", { locale: { date_order: "DDMM" } }],
    ["locale.week_start", { locale: { week_start: "Sunday" } }],
    ["ai.enabled", { ai: { enabled: "yes" } }],
    ["ai.idle_unload_minutes", { ai: { idle_unload_minutes: 0 } }],
    ["ai.idle_unload_minutes", { ai: { idle_unload_minutes: 2.5 } }],
    ["status_rules.blocked_after_days", { status_rules: { blocked_after_days: -1 } }],
    ["shortcuts.capture.open", { shortcuts: { "capture.open": 5 } }],
  ])("rejects bad %s", (path, partial) => {
    expect(issues({ format: 1, ...partial })).toEqual([path]);
  });

  it("allows ai.model to be null (no model downloaded yet)", () => {
    expect(issues({ format: 1, ai: { model: null } })).toEqual([]);
  });

  it("treats an empty section as absent", () => {
    expect(VaultConfig.parse({ format: 1, shortcuts: null })).toEqual({ format: 1 });
  });

  it("keeps unknown keys at every level", () => {
    const input = { ...full, sync: { tool: "syncthing" }, ai: { ...full.ai, threads: 4 } };
    expect(VaultConfig.parse(input)).toEqual(input);
  });
});

describe("resolveVaultConfig", () => {
  it("fills every missing setting from the defaults", () => {
    expect(resolveVaultConfig(VaultConfig.parse({ format: 2 }))).toEqual(DEFAULT_VAULT_CONFIG);
  });

  it("keeps the vault's own format: a format 1 vault is not upgraded by reading it", () => {
    expect(resolveVaultConfig(VaultConfig.parse({ format: 1 })).format).toBe(1);
  });

  it("keeps every setting that is present", () => {
    expect(resolveVaultConfig(VaultConfig.parse(full))).toEqual(full);
  });

  it("fills a partly written section key by key", () => {
    const resolved = resolveVaultConfig(
      VaultConfig.parse({ format: 1, locale: { date_order: "YMD" } }),
    );
    expect(resolved.locale).toEqual({ date_order: "YMD", week_start: "sunday" });
  });

  it("defaults match the VAULT_FORMAT.md §8 example", () => {
    expect(DEFAULT_VAULT_CONFIG).toEqual({
      format: 2,
      locale: { date_order: "DMY", week_start: "sunday" },
      ai: { enabled: true, model: null, idle_unload_minutes: 15 },
      status_rules: { blocked_after_days: 7, stale_after_days: 14 },
      shortcuts: {},
    });
  });
});
