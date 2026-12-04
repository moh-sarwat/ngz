// TEMPORARY diagnostic for macOS CI: prints raw watcher events for a hard-linked save.
import { watch as fsWatch } from "node:fs";
import { link, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { watch } from "chokidar";
import { it } from "vitest";

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

it("diag: raw events for link-then-rename", async () => {
  const vault = await mkdtemp(join(tmpdir(), "ngz-diag-"));
  for (const d of [".ngz/tmp", "entries", ".trash"])
    await mkdir(join(vault, d), { recursive: true });
  await pause(500);
  const events: string[] = [];
  const t0 = Date.now();
  const raw = fsWatch(vault, { recursive: true }, (e, f) =>
    events.push(`${Date.now() - t0} raw ${e} ${f}`),
  );
  const w = watch(vault, { ignoreInitial: true });
  w.on("all", (e, p) => events.push(`${Date.now() - t0} chok ${e} ${relative(vault, p)}`));
  await new Promise<void>((r) => w.once("ready", () => r()));
  events.push("--- link a");
  await writeFile(join(vault, ".ngz/tmp/x.tmp"), "a");
  await link(join(vault, ".ngz/tmp/x.tmp"), join(vault, "entries/a.md"));
  await rm(join(vault, ".ngz/tmp/x.tmp"));
  await pause(800);
  events.push("--- edit a");
  await writeFile(join(vault, "entries/a.md"), "edited");
  await pause(800);
  events.push("--- rename a to trash");
  await rename(join(vault, "entries/a.md"), join(vault, ".trash/a.md"));
  await pause(800);
  events.push("--- write b, rename b");
  await writeFile(join(vault, "entries/b.md"), "b");
  await pause(800);
  await rename(join(vault, "entries/b.md"), join(vault, ".trash/b.md"));
  await pause(800);
  raw.close();
  await w.close();
  await rm(vault, { recursive: true, force: true });
  console.log(`DIAG ${process.platform}\n${events.join("\n")}`);
}, 20_000);
