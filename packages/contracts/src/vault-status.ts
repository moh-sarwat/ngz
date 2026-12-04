// Which vault the app has open (ADR-0022). The folder always comes from the system folder
// dialog, the app's settings or NGZ_VAULT, never from the page; paths here are for showing.
import { z } from "zod";
import { NgzErrorCode } from "./errors.js";

/** Where the open vault came from: the app's settings, or `NGZ_VAULT` (not remembered). */
export const VaultSource = z.enum(["settings", "env"]);
export type VaultSource = z.infer<typeof VaultSource>;

export const VaultStatus = z.discriminatedUnion("state", [
  /** A vault is open at `path`. */
  z.strictObject({ state: z.literal("open"), path: z.string().min(1), from: VaultSource }),
  /** No vault has been chosen yet: the first-run screen. */
  z.strictObject({ state: z.literal("none") }),
  /**
   * The remembered vault (or `NGZ_VAULT`) could not be opened, e.g. its drive is not
   * connected (`VAULT_NOT_FOUND`). The remembered path is kept until another vault is chosen.
   */
  z.strictObject({
    state: z.literal("failed"),
    path: z.string().min(1),
    from: VaultSource,
    code: NgzErrorCode,
    message: z.string(),
  }),
]);
export type VaultStatus = z.infer<typeof VaultStatus>;

/** A vault was opened; the status is always `open`. */
const Opened = z.strictObject({
  outcome: z.literal("opened"),
  status: VaultStatus,
});
/** The user closed the folder dialog without choosing. Nothing changed. */
const Cancelled = z.strictObject({ outcome: z.literal("cancelled") });

/** What `vault.open` did. */
export const VaultOpenResult = z.discriminatedUnion("outcome", [
  Opened,
  Cancelled,
  /**
   * The chosen folder has no ngz.yaml. `empty` says whether `vault.create` with
   * `folder: "last-picked"` can make it a vault.
   */
  z.strictObject({
    outcome: z.literal("not-a-vault"),
    path: z.string().min(1),
    empty: z.boolean(),
  }),
]);
export type VaultOpenResult = z.infer<typeof VaultOpenResult>;

/** What `vault.create` did. */
export const VaultCreateResult = z.discriminatedUnion("outcome", [Opened, Cancelled]);
export type VaultCreateResult = z.infer<typeof VaultCreateResult>;
