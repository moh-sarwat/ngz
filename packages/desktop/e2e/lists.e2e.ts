// The shared entry list in the built app (ADR-0024), with real layout: only rows near the
// screen are in the page, j/k keep the focused row on screen, Enter opens an entry in place
// without rows overlapping, and e brings it into the input. Run with `pnpm e2e`.
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, _electron as electron, expect, test } from "@playwright/test";

const mainScript = join(import.meta.dirname, "..", "out", "main", "index.js");
const COUNT = 300;

let app: ElectronApplication;
let userData: string;
let vault: string;

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** `now` minus `minutes`, as an ISO timestamp with this computer's offset. */
function localStamp(now: Date, minutes: number): string {
  const d = new Date(now.getTime() - minutes * 60_000);
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  const zone = `${sign}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${zone}`;
}

/** A made-up ULID: `01JF` and the number in Crockford base 32. */
function ulid(n: number): string {
  const digits = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  let s = "";
  for (let v = n; s.length < 22; v = Math.floor(v / 32)) s = digits[v % 32] + s;
  return `01JF${s}`;
}

/** Entries logged today, one a minute back from now, so the list is long. */
async function seedToday(): Promise<void> {
  const now = new Date();
  // Keep every entry on today's date, even when the test runs just after midnight.
  const room = now.getHours() * 60 + now.getMinutes();
  for (let i = 0; i < COUNT; i++) {
    const at = localStamp(now, Math.min(i, room) + 1);
    const id = ulid(i + 1);
    const dir = join(vault, "entries", at.slice(0, 4), at.slice(5, 7));
    await mkdir(dir, { recursive: true });
    const name = `${at.slice(0, 10)}T${at.slice(11, 13)}${at.slice(14, 16)}_note_${id.slice(0, 10)}.md`;
    const body =
      i === 0
        ? "seeded entry 0 with more to say\nthe second line\nand a third"
        : `seeded entry ${i}`;
    await writeFile(
      join(dir, name),
      `---\nv: 1\nid: ${id}\ntype: note\noccurred: ${at}\ncreated: ${at}\nsource: cli\n---\n${body}\n`,
    );
  }
}

test.beforeAll(async () => {
  userData = await mkdtemp(join(tmpdir(), "ngz-e2e-"));
  // A temp copy of the example vault, never a real one.
  vault = await mkdtemp(join(tmpdir(), "ngz-e2e-vault-"));
  await cp(join(import.meta.dirname, "..", "..", "..", "examples", "vault"), vault, {
    recursive: true,
  });
  await seedToday();
  // English to start, saved as the user's choice so the in-app switch to Arabic works.
  await writeFile(
    join(userData, "settings.json"),
    `${JSON.stringify({ language: "en" })}
`,
  );
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== "ELECTRON_RENDERER_URL" && key !== "NGZ_LANGUAGE") {
      env[key] = value;
    }
  }
  app = await electron.launch({
    args: [mainScript],
    env: { ...env, NGZ_USER_DATA_DIR: userData, NGZ_VAULT: vault },
  });
});

test.afterAll(async () => {
  await app?.close();
  await rm(userData, { recursive: true, force: true });
  await rm(vault, { recursive: true, force: true });
});

test("a long list of today's entries puts only rows near the screen in the page", async () => {
  const win = await app.firstWindow();
  const list = win.getByRole("list", { name: "Today" });
  await expect(list.locator(".entry-row").first()).toBeVisible();
  const rendered = await list.locator(".entry-row").count();
  expect(rendered).toBeGreaterThan(5);
  expect(rendered).toBeLessThan(80);
});

test("j and k move through the list and keep the focused row on screen", async () => {
  const win = await app.firstWindow();
  const box = win.getByRole("textbox", { name: "New entry" });
  await box.focus();
  await box.press("Escape");
  await win.keyboard.press("j");
  const focused = win.locator(".entry-row:focus");
  await expect(focused).toContainText("seeded entry 0");
  for (let i = 0; i < 60; i++) await win.keyboard.press("j");
  await expect(focused).toContainText("seeded entry 60");
  await expect(focused).toBeInViewport();
  for (let i = 0; i < 60; i++) await win.keyboard.press("k");
  await expect(focused).toContainText("seeded entry 0");
  await expect(focused).toBeInViewport();
});

test("Enter opens an entry in place; the rows below make room; Esc folds it", async () => {
  const win = await app.firstWindow();
  const first = win.locator(".entry-row").filter({ hasText: "seeded entry 0" });
  await first.focus();
  const closed = await first.boundingBox();
  await win.keyboard.press("Enter");
  await expect(first.locator(".entry-details-body")).toHaveText(
    "seeded entry 0 with more to say\nthe second line\nand a third",
  );
  await expect(first.locator(".entry-details-fields")).toContainText("Logged");
  const index = Number(await first.getAttribute("data-index"));
  const nextRow = win.locator(`.entry-list > li[data-index="${index + 1}"]`);
  // The list measures the opened row after it grows, then moves the rows below: on a slow
  // runner that takes a frame or two after the text shows, so the check waits for it.
  await expect
    .poll(async () => {
      const open = await first.boundingBox();
      const next = await nextRow.boundingBox();
      if (open === null || closed === null || next === null) return "not laid out";
      if (open.height <= closed.height) return "not taller";
      // The next row starts below the opened one: nothing overlaps.
      return next.y >= open.y + open.height - 1 ? "ok" : "overlaps";
    })
    .toBe("ok");
  await win.screenshot({ path: test.info().outputPath("entry-opened.png") });
  await win.keyboard.press("Escape");
  await expect(first.locator(".entry-details")).toHaveCount(0);
});

test("e brings the entry into the input to edit; Esc cancels", async () => {
  const win = await app.firstWindow();
  const box = win.getByRole("textbox", { name: "New entry" });
  await win.locator(".entry-row").filter({ hasText: "seeded entry 0" }).focus();
  await win.keyboard.press("e");
  await expect(box).toBeFocused();
  await expect(box).toHaveValue(
    "seeded entry 0 with more to say\nthe second line\nand a third !note",
  );
  await expect(win.getByText("Editing the entry you chose.")).toBeVisible();
  await box.press("Escape");
  await expect(box).toHaveValue("");
});

test("in Arabic the list reads right to left, and an opened entry too", async () => {
  const win = await app.firstWindow();
  const box = win.getByRole("textbox", { name: "New entry" });
  await box.focus();
  await box.press("ControlOrMeta+Shift+KeyL");
  await expect(win.locator("html")).toHaveAttribute("dir", "rtl");
  const first = win.locator(".entry-row").filter({ hasText: "seeded entry 0" });
  await first.focus();
  await win.keyboard.press("Enter");
  await expect(first.locator(".entry-details-fields")).toContainText("سُجّل في");
  const row = await first.boundingBox();
  const type = await first.locator(".entry-row-type").boundingBox();
  // The type label sits at the right-hand start of the row.
  expect(row && type && type.x + type.width > row.x + row.width - 80).toBe(true);
  await win.screenshot({ path: test.info().outputPath("entry-opened-ar.png") });
  await win.keyboard.press("Escape");
  await win.keyboard.press("ControlOrMeta+Shift+KeyL");
  await expect(win.locator("html")).toHaveAttribute("dir", "ltr");
});
