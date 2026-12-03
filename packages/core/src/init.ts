// Creates a new vault (docs/VAULT_FORMAT.md §1): ngz.yaml, types.yaml and the empty folders.
// A folder that already holds either file is refused, so `ngz init` never touches a vault.
import { access, mkdir } from "node:fs/promises";
import { NgzError } from "@ngz/contracts";
import { writeAtomic } from "./atomic-write.js";
import { resolveInVault } from "./vault-path.js";

/** ngz.yaml for a new vault: the §8 example, so every setting is visible and editable. */
export const NEW_VAULT_CONFIG = `format: 1
locale:
  date_order: DMY        # DMY | MDY | YMD for numeric dates like 28/11
  week_start: sunday
ai:
  enabled: true
  model: null            # a models.yaml id, set after download
  idle_unload_minutes: 15
status_rules:
  blocked_after_days: 7
  stale_after_days: 14
shortcuts: {}            # user remaps: {action-id: "Ctrl+Alt+N"}
`;

/** types.yaml for a new vault: the SPEC's ten types, one per line (equals DEFAULT_TYPES). */
export const NEW_VAULT_TYPES = `- {key: update,     label: Update,     label_ar: تحديث,  letter: u, loop: false}
- {key: blocker,    label: Blocker,    label_ar: عائق,   letter: b, loop: true,  keywords: [blocked, stuck, "can't proceed", متوقف]}
- {key: decision,   label: Decision,   label_ar: قرار,   letter: d, loop: false, keywords: [decided, agreed, approved, تقرر]}
- {key: meeting,    label: Meeting,    label_ar: اجتماع, letter: m, loop: false}
- {key: discussion, label: Discussion, label_ar: نقاش,   letter: c, loop: false}
- {key: objection,  label: Objection,  label_ar: اعتراض, letter: o, loop: true,  keywords: [objected, pushed back, disagrees]}
- {key: risk,       label: Risk,       label_ar: مخاطرة, letter: r, loop: true,  keywords: [risk, might slip, concern]}
- {key: action,     label: Action,     label_ar: إجراء,  letter: a, loop: true,  fields: [owner, due]}
- {key: waiting,    label: Waiting on, label_ar: بانتظار, letter: w, loop: true, fields: [owner, due], keywords: [waiting for, pending from]}
- {key: note,       label: Note,       label_ar: ملاحظة, letter: n, loop: false}
`;

/**
 * Makes `folder` a vault, creating it if needed. Throws `VAULT_FILE_EXISTS`, writing nothing,
 * if ngz.yaml or types.yaml is already there. Returns the files written.
 */
export async function initVault(folder: string): Promise<string[]> {
  for (const rel of ["ngz.yaml", "types.yaml"]) {
    if (await exists(resolveInVault(folder, rel).abs)) {
      throw new NgzError("VAULT_FILE_EXISTS", `${rel} already exists in ${folder}`);
    }
  }
  try {
    for (const rel of ["projects", "entries"]) {
      await mkdir(resolveInVault(folder, rel).abs, { recursive: true });
    }
  } catch (cause) {
    throw new NgzError("VAULT_WRITE_FAILED", `could not create a vault in ${folder}`, { cause });
  }
  // ngz.yaml last: it is what marks the folder as a vault, so a failure before it leaves none.
  await writeAtomic(folder, resolveInVault(folder, "types.yaml"), NEW_VAULT_TYPES, "create");
  await writeAtomic(folder, resolveInVault(folder, "ngz.yaml"), NEW_VAULT_CONFIG, "create");
  return ["ngz.yaml", "types.yaml"];
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw new NgzError("VAULT_READ_FAILED", `could not check ${path}`, { cause });
  }
}
