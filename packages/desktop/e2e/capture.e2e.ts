// The capture screen in the built app (ADR-0023): typing shows chips, Enter saves to disk, and
// Alt+Enter creates a project named after # before saving into it. Today's entries show under
// the input in the shared list (ADR-0024), and ↑ edits the newest entry in place (M1.7b).
// Run with `pnpm e2e`.
import { cp, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, _electron as electron, expect, test } from "@playwright/test";

const mainScript = join(import.meta.dirname, "..", "out", "main", "index.js");

let app: ElectronApplication;
let userData: string;
let vault: string;

test.beforeAll(async () => {
  userData = await mkdtemp(join(tmpdir(), "ngz-e2e-"));
  // A temp copy of the example vault, never a real one.
  vault = await mkdtemp(join(tmpdir(), "ngz-e2e-vault-"));
  await cp(join(import.meta.dirname, "..", "..", "..", "examples", "vault"), vault, {
    recursive: true,
  });
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== "ELECTRON_RENDERER_URL") env[key] = value;
  }
  app = await electron.launch({
    args: [mainScript],
    env: { ...env, NGZ_USER_DATA_DIR: userData, NGZ_VAULT: vault, NGZ_LANGUAGE: "en" },
  });
});

test.afterAll(async () => {
  await app?.close();
  await rm(userData, { recursive: true, force: true });
  await rm(vault, { recursive: true, force: true });
});

/** The text of every entry file in the vault. */
async function entryTexts(): Promise<string[]> {
  const files = await readdir(join(vault, "entries"), { recursive: true });
  return Promise.all(
    files.filter((f) => f.endsWith(".md")).map((f) => readFile(join(vault, "entries", f), "utf8")),
  );
}

test("typing shows chips, and Enter saves the line to disk", async () => {
  const win = await app.firstWindow();
  const box = win.getByRole("textbox", { name: "New entry" });
  await expect(box).toBeFocused();
  await box.pressSequentially("#atlas !d e2e typed in the box @sara");
  const chips = win.getByRole("list", { name: "What NGZ read" });
  await expect(chips).toContainText("Atlas checkout redesign");
  await expect(chips).toContainText("Decision");
  await expect(chips).toContainText("@sara");
  await box.press("Enter");
  await expect(win.getByRole("status").locator("p").first()).toHaveText("Saved in #atlas");
  await expect(box).toHaveValue("");
  const saved = (await entryTexts()).find((t) => t.includes("e2e typed in the box"));
  expect(saved).toContain("project: atlas");
  expect(saved).toContain("type: decision");
});

test("Shift+Enter adds a line; both lines are saved", async () => {
  const win = await app.firstWindow();
  const box = win.getByRole("textbox", { name: "New entry" });
  await box.pressSequentially("#harbor first line");
  await box.press("Shift+Enter");
  await box.pressSequentially("second line");
  await expect(box).toHaveValue("#harbor first line\nsecond line");
  await box.press("Enter");
  await expect(win.getByRole("status").locator("p").first()).toHaveText("Saved in #harbor");
  const saved = (await entryTexts()).find((t) => t.includes("first line"));
  expect(saved).toContain("first line\nsecond line\n");
});

test("Alt+Enter creates the project named after #, then saves into it", async () => {
  const win = await app.firstWindow();
  const box = win.getByRole("textbox", { name: "New entry" });
  await box.pressSequentially("#Orchard e2e kickoff");
  await expect(win.getByText("No project has this name. Create it?")).toBeVisible();
  await box.press("Alt+Enter");
  await expect(win.getByRole("status").locator("p").first()).toHaveText("Saved in #orchard");
  expect(await readFile(join(vault, "projects", "orchard.md"), "utf8")).toContain("name: Orchard");
  const saved = (await entryTexts()).find((t) => t.includes("e2e kickoff"));
  expect(saved).toContain("project: orchard");
});

test("today's entries show under the input, by project", async () => {
  const win = await app.firstWindow();
  const list = win.getByRole("list", { name: "Today" });
  await expect(list).toContainText("e2e kickoff");
  /** The text of each entry row under the project heading starting with `name`. */
  const under = async (name: string) => {
    const rows = await list.locator(":scope > li").evaluateAll((items) =>
      items.map((li) => ({
        heading: li.querySelector("h4") !== null,
        text: li.textContent ?? "",
      })),
    );
    const at = rows.findIndex((r) => r.heading && r.text.startsWith(name));
    const end = rows.findIndex((r, i) => i > at && r.heading);
    return rows.slice(at + 1, end < 0 ? undefined : end).map((r) => r.text);
  };
  expect((await under("Atlas checkout redesign")).join()).toContain("e2e typed in the box");
  expect((await under("Orchard")).join()).toContain("e2e kickoff");
});

test("↑ edits the newest entry in place; Esc cancels", async () => {
  const win = await app.firstWindow();
  const box = win.getByRole("textbox", { name: "New entry" });
  await box.focus();
  const before = (await entryTexts()).length;
  await box.press("ArrowUp");
  await expect(box).toHaveValue("e2e kickoff #orchard !note");
  await box.press("End");
  await box.pressSequentially(" revised +q4");
  await box.press("Enter");
  await expect(win.getByRole("status").locator("p").first()).toHaveText("Edit saved in #orchard");
  const texts = await entryTexts();
  expect(texts).toHaveLength(before);
  const edited = texts.find((t) => t.includes("e2e kickoff revised"));
  expect(edited).toContain("tags: [q4]");
  expect(edited).toContain("edited: ");
  expect(texts.some((t) => t.includes("e2e kickoff\n"))).toBe(false);

  await box.press("ArrowUp");
  await expect(box).toHaveValue("e2e kickoff revised #orchard !note +q4");
  await box.press("Escape");
  await expect(box).toHaveValue("");
  await expect(box).toBeFocused();
  expect(await entryTexts()).toEqual(texts);
});

test("suggestions after # and ! fill in the token; !status at risk sets the status", async () => {
  const win = await app.firstWindow();
  const box = win.getByRole("textbox", { name: "New entry" });
  await box.pressSequentially("#atl");
  const list = win.getByRole("listbox", { name: "Suggestions" });
  await expect(list).toContainText("#atlas");
  await box.press("Tab");
  await expect(box).toHaveValue("#atlas ");
  // Not "!risk": the example vault has a type called risk, so that word is already whole.
  await box.pressSequentially("!at-r");
  await expect(list).toContainText("!status at-risk");
  await box.press("Enter");
  await expect(box).toHaveValue("#atlas !status at-risk ");
  await box.pressSequentially("e2e vendor late");
  await box.press("Enter");
  await expect(win.getByRole("status").locator("p").first()).toHaveText("Saved in #atlas");
  const saved = (await entryTexts()).find((t) => t.includes("e2e vendor late"));
  expect(saved).toContain("type: status");
  expect(saved).toContain("status: at-risk");
});

test("!status with no status word still saves, with a hint", async () => {
  const win = await app.firstWindow();
  const box = win.getByRole("textbox", { name: "New entry" });
  await box.pressSequentially("#atlas !status Pending e2e");
  await box.press("Escape");
  await box.focus();
  await box.press("Enter");
  await expect(win.getByRole("status").locator("p").first()).toHaveText("Saved in #atlas");
  const saved = (await entryTexts()).find((t) => t.includes("Pending e2e"));
  expect(saved).toContain("type: note");
  expect(saved).toContain("!status Pending e2e");
});
