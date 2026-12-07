// ngz.yaml (docs/VAULT_FORMAT.md §8).
import { z } from "zod";
import { withEmptyOptionals } from "./primitives.js";

/**
 * The newest vault format this build understands, and the one a new vault gets. Every
 * older one is read too; `ngz migrate` upgrades a vault (docs/VAULT_FORMAT.md §11).
 */
export const VAULT_FORMAT_VERSION = 2;

/** A vault format this build reads: 1 or 2. */
export const VaultFormat = z.union([z.literal(1), z.literal(VAULT_FORMAT_VERSION)]);
export type VaultFormat = z.infer<typeof VaultFormat>;

export const DateOrder = z.enum(["DMY", "MDY", "YMD"]);
export type DateOrder = z.infer<typeof DateOrder>;

export const WeekStart = z.enum([
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
]);
export type WeekStart = z.infer<typeof WeekStart>;

const days = z.number().int().positive();

/**
 * ngz.yaml as written. Only `format` is required; a missing setting takes its value from
 * DEFAULT_VAULT_CONFIG (see resolveVaultConfig) and is not written back. Unknown keys are kept
 * at every level.
 */
export const VaultConfig = withEmptyOptionals(
  ["locale", "ai", "status_rules", "shortcuts"],
  z.looseObject({
    format: VaultFormat,
    locale: z
      .looseObject({
        date_order: DateOrder.optional(),
        week_start: WeekStart.optional(),
      })
      .optional(),
    ai: z
      .looseObject({
        enabled: z.boolean().optional(),
        model: z.string().min(1).nullable().optional(),
        idle_unload_minutes: days.optional(),
      })
      .optional(),
    status_rules: z
      .looseObject({
        blocked_after_days: days.optional(),
        stale_after_days: days.optional(),
      })
      .optional(),
    /** User remaps: `{action-id: "Ctrl+Alt+N"}`. */
    shortcuts: z.record(z.string().min(1), z.string().min(1)).optional(),
  }),
);
export type VaultConfig = z.infer<typeof VaultConfig>;

/** Every setting filled in, for code that reads the config. */
export interface ResolvedVaultConfig {
  format: VaultFormat;
  locale: { date_order: DateOrder; week_start: WeekStart };
  ai: { enabled: boolean; model: string | null; idle_unload_minutes: number };
  status_rules: { blocked_after_days: number; stale_after_days: number };
  shortcuts: Record<string, string>;
}

/** The values in the VAULT_FORMAT.md §8 example; `ngz init` writes these. */
export const DEFAULT_VAULT_CONFIG: ResolvedVaultConfig = {
  format: VAULT_FORMAT_VERSION,
  locale: { date_order: "DMY", week_start: "sunday" },
  ai: { enabled: true, model: null, idle_unload_minutes: 15 },
  status_rules: { blocked_after_days: 7, stale_after_days: 14 },
  shortcuts: {},
};

/** Fills every missing setting from DEFAULT_VAULT_CONFIG. Unknown keys are not carried. */
export function resolveVaultConfig(config: VaultConfig): ResolvedVaultConfig {
  const d = DEFAULT_VAULT_CONFIG;
  return {
    format: config.format,
    locale: {
      date_order: config.locale?.date_order ?? d.locale.date_order,
      week_start: config.locale?.week_start ?? d.locale.week_start,
    },
    ai: {
      enabled: config.ai?.enabled ?? d.ai.enabled,
      model: config.ai?.model ?? d.ai.model,
      idle_unload_minutes: config.ai?.idle_unload_minutes ?? d.ai.idle_unload_minutes,
    },
    status_rules: {
      blocked_after_days:
        config.status_rules?.blocked_after_days ?? d.status_rules.blocked_after_days,
      stale_after_days: config.status_rules?.stale_after_days ?? d.status_rules.stale_after_days,
    },
    shortcuts: { ...config.shortcuts },
  };
}
