// Whether the open vault is backed up with Git (ADR-0032). Not part of the vault format: the
// switch is kept in the app's settings, and the commits are Git's own.
import { z } from "zod";
import { NgzErrorCode } from "./errors.js";

/** A time as Date's toISOString writes it. */
const Time = z.iso.datetime();

/**
 * - `off`: backup is off, or no vault is open.
 * - `on`: commits run a minute after changes. `lastCommit` is when NGZ last committed in this
 *   session (none when nothing has changed yet). `failure` is set while commits are failing;
 *   the next try is a minute later.
 */
export const BackupStatus = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("off") }),
  z.strictObject({
    state: z.literal("on"),
    lastCommit: Time.optional(),
    failure: z.strictObject({ code: NgzErrorCode, message: z.string(), at: Time }).optional(),
  }),
]);
export type BackupStatus = z.infer<typeof BackupStatus>;
