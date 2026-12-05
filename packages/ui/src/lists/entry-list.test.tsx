// @vitest-environment jsdom
// The shared entry list (ADR-0024): keys from the registry, opening in place, and only the
// rows near the screen in the page. jsdom has no layout, so every row counts as its estimated
// height and the window as 768 px tall.
import { resolveShortcuts } from "@ngz/contracts";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../i18n/i18n.js";
import { ShortcutProvider } from "../shortcuts/shortcuts.js";
import { EntryList, type ListEntry, type ListGroup } from "./entry-list.js";

// jsdom does not scroll; this stands in for the browser. The page is as tall as the list.
const scrollTo = vi.fn();
beforeEach(() => {
  scrollTo.mockClear();
  vi.spyOn(window, "scrollTo").mockImplementation(((options: ScrollToOptions) => {
    scrollTo(options);
    window.scrollY = options.top ?? 0;
    window.dispatchEvent(new Event("scroll"));
  }) as typeof window.scrollTo);
  // The list starts at the top of the page, so it moves up as the page scrolls.
  const rect = HTMLElement.prototype.getBoundingClientRect;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.classList.contains("entry-list")) return new DOMRect(0, -window.scrollY, 0, 0);
    return rect.call(this);
  });
  vi.spyOn(document.documentElement, "scrollHeight", "get").mockImplementation(() => {
    const list = document.querySelector<HTMLElement>(".entry-list");
    return Number.parseInt(list?.style.blockSize ?? "0", 10) || 0;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.scrollY = 0;
});

const entry = (n: number, over: Partial<ListEntry> = {}): ListEntry => ({
  path: `entries/2026/12/e${n}.md`,
  id: "01JF0000000000000000000000",
  type: "note",
  occurred: "2026-12-05T09:00:00+03:00",
  created: "2026-12-05T09:01:00+03:00",
  people: [],
  tags: [],
  open: false,
  body: `entry ${n}\nmore of entry ${n}\n`,
  typeLabel: { label: "Note", labelAr: "ملاحظة" },
  ...over,
});

const group = (key: string, entries: ListEntry[]): ListGroup => ({ key, heading: key, entries });

const BINDINGS = resolveShortcuts({}).bindings;

function List({
  groups,
  onEdit = () => {},
  markedPath,
}: {
  groups: ListGroup[];
  onEdit?: ((e: ListEntry) => void) | undefined;
  markedPath?: string | undefined;
}) {
  return (
    <ShortcutProvider bindings={BINDINGS} mac={false}>
      <h3 id="t">Today</h3>
      <button type="button">elsewhere</button>
      <EntryList
        groups={groups}
        labelledBy="t"
        markedPath={markedPath}
        markedLabel="(editing)"
        whenShown={(e) => e.occurred.slice(11, 16)}
        onEdit={onEdit}
      />
    </ShortcutProvider>
  );
}

function show(
  groups: ListGroup[],
  options: { onEdit?: (e: ListEntry) => void; language?: "en" | "ar"; markedPath?: string } = {},
) {
  const i18n = createI18n(options.language ?? "en", document);
  const view = render(
    <I18nextProvider i18n={i18n}>
      <List groups={groups} onEdit={options.onEdit} markedPath={options.markedPath} />
    </I18nextProvider>,
  );
  const rerender = (next: ListGroup[]) =>
    view.rerender(
      <I18nextProvider i18n={i18n}>
        <List groups={next} onEdit={options.onEdit} markedPath={options.markedPath} />
      </I18nextProvider>,
    );
  return { rerender };
}

const KEYS = {
  j: { key: "j", code: "KeyJ" },
  k: { key: "k", code: "KeyK" },
  e: { key: "e", code: "KeyE" },
  enter: { key: "Enter", code: "Enter" },
  esc: { key: "Escape", code: "Escape" },
} as const;

/** Presses a key where focus is, as the user would. */
const press = async (name: keyof typeof KEYS) => {
  fireEvent.keyDown(document.activeElement ?? document.body, KEYS[name]);
  await act(async () => {});
};

const focused = () => document.activeElement?.getAttribute("data-path");
const rows = () => document.querySelectorAll(".entry-row");

describe("entry list", () => {
  it("is a list named by its title, with group headings and one line per entry", () => {
    show([group("atlas", [entry(1), entry(2)]), group("inbox", [entry(3)])]);
    const list = screen.getByRole("list", { name: "Today" });
    const items = list.querySelectorAll(".entry-list > li");
    expect([...items].map((i) => i.textContent)).toEqual([
      "atlas",
      "Noteentry 109:00",
      "Noteentry 209:00",
      "inbox",
      "Noteentry 309:00",
    ]);
    // Only the first line shows until the entry is opened.
    expect(list.textContent).not.toContain("more of entry 1");
  });

  it("j from outside the list focuses the first entry, then j and k move, stopping at the ends", async () => {
    show([group("atlas", [entry(1), entry(2)]), group("inbox", [entry(3)])]);
    await press("j");
    expect(focused()).toBe("entries/2026/12/e1.md");
    await press("k");
    expect(focused()).toBe("entries/2026/12/e1.md");
    await press("j");
    await press("j");
    expect(focused()).toBe("entries/2026/12/e3.md");
    await press("j");
    expect(focused()).toBe("entries/2026/12/e3.md");
    await press("k");
    expect(focused()).toBe("entries/2026/12/e2.md");
  });

  it("shows an entry in two groups as two rows, each moved to and opened on its own", async () => {
    // As on the project screen: a decision is under "Last decisions" and in the timeline.
    show([group("decisions", [entry(1)]), group("day", [entry(2), entry(1)])]);
    const row = () => document.activeElement?.getAttribute("data-row");
    await press("j");
    expect(row()).toBe("decisions\nentries/2026/12/e1.md");
    await press("j");
    await press("j");
    expect(row()).toBe("day\nentries/2026/12/e1.md");
    await press("enter");
    const open = [...rows()].filter((r) => r.getAttribute("data-expanded") === "true");
    expect(open.map((r) => r.getAttribute("data-row"))).toEqual(["day\nentries/2026/12/e1.md"]);
    await press("k");
    expect(row()).toBe("day\nentries/2026/12/e2.md");
  });

  it("keeps focus on an entry whose group changed, as after p moves it", async () => {
    const { rerender } = show([group("atlas", [entry(1), entry(2)]), group("harbor", [entry(3)])]);
    await press("j");
    await press("j");
    expect(focused()).toBe("entries/2026/12/e2.md");
    rerender([group("atlas", [entry(1)]), group("harbor", [entry(2), entry(3)])]);
    await act(async () => {});
    await press("j");
    expect(focused()).toBe("entries/2026/12/e3.md");
  });

  it("only the entry the keys act on can be reached with Tab", async () => {
    show([group("atlas", [entry(1), entry(2)])]);
    const tabbable = () => [...rows()].filter((r) => r.getAttribute("tabindex") === "0");
    expect(tabbable().map((r) => r.getAttribute("data-path"))).toEqual(["entries/2026/12/e1.md"]);
    await press("j");
    await press("j");
    expect(tabbable().map((r) => r.getAttribute("data-path"))).toEqual(["entries/2026/12/e2.md"]);
  });

  it("focusing a row, as a click does, makes it the one the keys act on", async () => {
    show([group("atlas", [entry(1), entry(2), entry(3)])]);
    const second = rows()[1] as HTMLElement;
    second.focus();
    await act(async () => {});
    await press("j");
    expect(focused()).toBe("entries/2026/12/e3.md");
  });

  it("coming back with j returns to the entry left, not the first", async () => {
    show([group("atlas", [entry(1), entry(2), entry(3)])]);
    await press("j");
    await press("j");
    await press("j");
    screen.getByRole("button", { name: "elsewhere" }).focus();
    await press("j");
    expect(focused()).toBe("entries/2026/12/e3.md");
  });

  it("Enter opens the entry in place with all its text and fields; Enter or Esc folds it", async () => {
    show([
      group("atlas", [
        entry(1, {
          project: "atlas",
          type: "action",
          people: ["sara"],
          owner: "sara",
          due: "2026-12-10",
          tags: ["legal"],
          typeLabel: { label: "Action", labelAr: "إجراء" },
        }),
      ]),
    ]);
    await press("j");
    await press("enter");
    const row = rows()[0] as HTMLElement;
    expect(row.dataset.expanded).toBe("true");
    expect(row.querySelector(".entry-row-body")?.textContent).toBe("");
    const body = row.querySelector(".entry-details-body");
    expect(body?.textContent).toBe("entry 1\nmore of entry 1");
    expect(body?.getAttribute("dir")).toBe("auto");
    const fields = [...row.querySelectorAll(".entry-details-fields > div")].map((d) => [
      d.querySelector("dt")?.textContent,
      d.querySelector("dd")?.textContent,
    ]);
    expect(fields).toEqual([
      ["Type", "Action"],
      ["Project", "#atlas"],
      ["Happened", "2026-12-05 09:00"],
      ["Logged", "2026-12-05 09:01"],
      ["Due", "2026-12-10"],
      ["Owner", "@sara"],
      ["People", "@sara"],
      ["Tags", "+legal"],
    ]);
    await press("enter");
    expect(row.dataset.expanded).toBeUndefined();
    await press("enter");
    await press("esc");
    expect(row.dataset.expanded).toBeUndefined();
  });

  it("shows an entry without a project as in the Inbox, and leaves out fields it lacks", async () => {
    show([group("inbox", [entry(1)])]);
    await press("j");
    await press("enter");
    const labels = [...document.querySelectorAll(".entry-details-fields dt")].map(
      (d) => d.textContent,
    );
    expect(labels).toEqual(["Type", "Project", "Happened", "Logged"]);
    expect(document.querySelector(".entry-details-fields dd")?.nextSibling).toBeNull();
    expect(screen.getByText("Inbox")).toBeTruthy();
  });

  it("e asks to edit the entry the keys act on", async () => {
    const onEdit = vi.fn();
    show([group("atlas", [entry(1), entry(2)])], { onEdit });
    await press("j");
    await press("j");
    await press("e");
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onEdit.mock.calls[0]?.[0]).toMatchObject({ path: "entries/2026/12/e2.md" });
  });

  it("Enter and e do nothing to the list while focus is elsewhere", async () => {
    const onEdit = vi.fn();
    show([group("atlas", [entry(1)])], { onEdit });
    const button = screen.getByRole("button", { name: "elsewhere" });
    button.focus();
    const click = vi.fn();
    button.addEventListener("keydown", click);
    await press("enter");
    await press("e");
    expect(onEdit).not.toHaveBeenCalled();
    expect(rows()[0]?.getAttribute("data-expanded")).toBeNull();
    // The key reached the button untouched.
    expect(click).toHaveBeenCalledTimes(2);
    expect(click.mock.calls[0]?.[0].defaultPrevented).toBe(false);
  });

  it("keeps its place when the list is read again, even if that entry went away", async () => {
    const { rerender } = show([group("atlas", [entry(1), entry(2), entry(3)])]);
    await press("j");
    await press("j");
    expect(focused()).toBe("entries/2026/12/e2.md");
    // A new entry above: the same entry stays the one the keys act on.
    rerender([group("atlas", [entry(0), entry(1), entry(2), entry(3)])]);
    await act(async () => {});
    await press("j");
    expect(focused()).toBe("entries/2026/12/e3.md");
    // That one is trashed elsewhere: the one now in its place takes over.
    rerender([group("atlas", [entry(0), entry(1), entry(2)])]);
    await act(async () => {});
    await press("k");
    expect(focused()).toBe("entries/2026/12/e1.md");
  });

  it("marks an entry, and says so to a screen reader", () => {
    show([group("atlas", [entry(1), entry(2)])], { markedPath: "entries/2026/12/e2.md" });
    const marked = document.querySelector('[aria-current="true"]');
    expect(marked?.getAttribute("data-path")).toBe("entries/2026/12/e2.md");
    expect(marked?.textContent).toContain("(editing)");
  });

  it("shows type labels and field names in Arabic", async () => {
    show([group("atlas", [entry(1)])], { language: "ar" });
    expect(rows()[0]?.textContent).toContain("ملاحظة");
    await press("j");
    await press("enter");
    expect(document.querySelector(".entry-details-fields dt")?.textContent).toBe("النوع");
  });
});

describe("a long list", () => {
  const many = (n: number) =>
    group(
      "atlas",
      Array.from({ length: n }, (_, i) => entry(i)),
    );

  it("puts only the rows near the screen in the page, and does not scroll it on showing", () => {
    show([many(10_000)]);
    expect(window.scrollY).toBe(0);
    const count = rows().length;
    expect(count).toBeGreaterThan(10);
    expect(count).toBeLessThan(60);
    // The list is as tall as all its rows, so the page scrolls as if they were all there.
    const list = screen.getByRole("list", { name: "Today" }) as HTMLElement;
    expect(Number.parseInt(list.style.blockSize, 10)).toBeGreaterThan(10_000 * 30);
  });

  it("j past the last row in the page scrolls to the next one and focuses it", async () => {
    show([many(10_000)]);
    await press("j");
    const last = [...rows()].at(-1)?.getAttribute("data-path");
    const lastIndex = Number(last?.match(/e(\d+)\.md$/)?.[1]);
    for (let i = 0; i <= lastIndex; i++) await press("j");
    expect(focused()).toBe(`entries/2026/12/e${lastIndex + 1}.md`);
    expect(scrollTo).toHaveBeenCalled();
    expect(window.scrollY).toBeGreaterThan(0);
    expect(rows().length).toBeLessThan(60);
  });
});
