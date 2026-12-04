// Checks the look in styles.css against docs/SPEC.md "Visual design" and ADR-0020: text is
// readable (WCAG AA) in both themes, three type sizes, a 4 px grid, and the Arabic font bundled.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = join(dirname(fileURLToPath(import.meta.url)), "..", "packages", "ui", "src");
const css = readFileSync(join(here, "styles.css"), "utf8");

/** The custom properties declared directly in a block of CSS. */
function tokens(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    const [, name, value] = m;
    if (name !== undefined && value !== undefined) out[name] = value.trim();
  }
  return out;
}

/** The body of the first `{ ... }` after `start` in the stylesheet (no nested braces). */
function blockAfter(start: string): string {
  const at = css.indexOf(start);
  if (at < 0) throw new Error(`styles.css has no ${start}`);
  const open = css.indexOf("{", at + start.length);
  const close = css.indexOf("}", open);
  return css.slice(open + 1, close);
}

const darkMedia = "@media (prefers-color-scheme: dark)";
const light = tokens(blockAfter(":root"));
const dark = { ...light, ...tokens(blockAfter(`${darkMedia} {\n  :root`)) };

/** WCAG 2.x relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (m === null) throw new Error(`not a #rrggbb colour: ${hex}`);
  const [r, g, b] = m.slice(1).map((h) => {
    const c = Number.parseInt(h, 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Every text colour, on every background it is drawn on. */
const pairs: [text: string, background: string][] = [
  ["--text", "--bg"],
  ["--text", "--surface"],
  ["--text-muted", "--bg"],
  ["--text-muted", "--surface"],
  ["--accent", "--bg"],
  ["--accent", "--surface"],
  ["--danger", "--bg"],
  ["--danger", "--surface"],
  ["--on-accent", "--accent"],
];

describe("theme colours", () => {
  it("checks the contrast formula against known values", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
  });

  it("reads a dark theme that differs from the light one", () => {
    expect(dark["--bg"]).not.toBe(light["--bg"]);
    expect(Object.keys(tokens(blockAfter(`${darkMedia} {\n  :root`)))).toContain("--accent");
  });

  it("keeps the teal accent from ADR-0020", () => {
    expect(light["--accent"]).toBe("#0f766e");
    expect(dark["--accent"]).toBe("#2dd4bf");
  });

  for (const [theme, t] of [
    ["light", light],
    ["dark", dark],
  ] as const) {
    it.each(pairs)(`${theme}: %s on %s meets WCAG AA (4.5:1)`, (text, background) => {
      const fg = t[text];
      const bg = t[background];
      if (fg === undefined || bg === undefined) throw new Error(`missing ${text} or ${background}`);
      expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
    });
  }
});

describe("type and spacing", () => {
  const px = (v: string | undefined) => Number(/^(\d+)px$/.exec(v ?? "")?.[1] ?? Number.NaN);

  it("has exactly three type sizes: 13, 15 and 20 px", () => {
    const sizes = Object.entries(light).filter(([k]) => k.startsWith("--text-") && px(light[k]));
    expect(sizes.map(([, v]) => v).sort()).toEqual(["13px", "15px", "20px"]);
  });

  it("puts every space, radius and line height on the 4 px grid", () => {
    const grid = Object.entries(light).filter(([k]) => /^--(space|radius|line)/.test(k));
    expect(grid.length).toBeGreaterThan(0);
    for (const [name, value] of grid) expect(px(value) % 4, name).toBe(0);
  });

  it("sizes text only through the type tokens", () => {
    const sizes = [...css.matchAll(/(?<!-)font-size\s*:\s*([^;]+);/g)].map((m) => m[1]?.trim());
    expect(sizes.length).toBeGreaterThan(0);
    for (const size of sizes) expect(size).toMatch(/^var\(--text-(small|body|title)\)$/);
  });
});

describe("Arabic font", () => {
  it("bundles the IBM Plex Sans Arabic files the stylesheet loads, with their licence", () => {
    const urls = [...css.matchAll(/url\("\.\/(fonts\/[^"]+)"\)/g)].map((m) => m[1] ?? "");
    expect(urls).toEqual([
      "fonts/IBMPlexSansArabic-Regular.woff2",
      "fonts/IBMPlexSansArabic-SemiBold.woff2",
    ]);
    for (const url of urls) expect(existsSync(join(here, url)), url).toBe(true);
    expect(readFileSync(join(here, "fonts/OFL.txt"), "utf8")).toContain("SIL Open Font License");
  });

  it("uses the Arabic font for Arabic characters only, before the system font", () => {
    expect(css.match(/unicode-range:[^;]*U\+0600-06FF/g)).toHaveLength(2);
    expect(light["--font-ui"]).toMatch(/^"NGZ Arabic", system-ui/);
  });
});
