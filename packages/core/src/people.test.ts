import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addPeople } from "./people.js";
import { readPeople } from "./read.js";

let vault: string;
const file = () => join(vault, "people.yaml");

beforeEach(async () => {
  vault = await mkdtemp(join(tmpdir(), "ngz-people-"));
  await writeFile(join(vault, "ngz.yaml"), "format: 1\n");
});

afterEach(async () => {
  await rm(vault, { recursive: true, force: true });
});

async function people() {
  const read = await readPeople(vault);
  if (!read.ok) throw new Error(read.problem.message);
  return read.file.data;
}

describe("addPeople", () => {
  it("creates people.yaml with name equal to the handle", async () => {
    expect(await addPeople(vault, ["sara", "omar"])).toEqual(["sara", "omar"]);
    expect(await readFile(file(), "utf8")).toBe(
      "- {handle: sara, name: sara}\n- {handle: omar, name: omar}\n",
    );
  });

  it("appends after the lines already there, keeping them byte for byte", async () => {
    const before = "# team\n- {handle: sara,   name: Sara Haddad, aliases: [سارة]}  # lead\n";
    await writeFile(file(), before);
    expect(await addPeople(vault, ["sara", "omar"])).toEqual(["omar"]);
    expect(await readFile(file(), "utf8")).toBe(`${before}- {handle: omar, name: omar}\n`);
  });

  it("adds a newline when the file does not end with one", async () => {
    await writeFile(file(), "- {handle: sara, name: Sara}");
    await addPeople(vault, ["omar"]);
    expect((await people()).map((p) => p.handle)).toEqual(["sara", "omar"]);
  });

  it("writes nothing when everyone is known, or for repeats", async () => {
    await writeFile(file(), "- {handle: sara, name: Sara}\r\n");
    expect(await addPeople(vault, ["sara", "sara"])).toEqual([]);
    expect(await readFile(file(), "utf8")).toBe("- {handle: sara, name: Sara}\r\n");
    expect(await addPeople(vault, ["omar", "omar"])).toEqual(["omar"]);
    expect((await people()).map((p) => p.handle)).toEqual(["sara", "omar"]);
  });

  it("quotes a handle YAML would read as another type", async () => {
    await addPeople(vault, ["null", "true", "1"]);
    expect(await people()).toEqual([
      { handle: "null", name: "null" },
      { handle: "true", name: "true" },
      { handle: "1", name: "1" },
    ]);
  });

  it("never rewrites a people.yaml that does not parse", async () => {
    await writeFile(file(), "- {handle: sara, name: [\n");
    await expect(addPeople(vault, ["omar"])).rejects.toMatchObject({ code: "VAULT_FILE_INVALID" });
    expect(await readFile(file(), "utf8")).toBe("- {handle: sara, name: [\n");
  });

  it("leaves a flow list alone rather than reformat it", async () => {
    await writeFile(file(), "[{handle: sara, name: Sara}]\n");
    await expect(addPeople(vault, ["omar"])).rejects.toMatchObject({ code: "VAULT_FILE_INVALID" });
    expect(await readFile(file(), "utf8")).toBe("[{handle: sara, name: Sara}]\n");
  });

  it("refuses an invalid handle", async () => {
    await expect(addPeople(vault, ["Sara"])).rejects.toMatchObject({ code: "VAULT_DATA_INVALID" });
  });
});
