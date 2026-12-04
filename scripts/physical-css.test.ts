// The check for physical CSS (CLAUDE.md hard rule 7): first on samples, then on the real UI.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { findPhysicalCss } from "./physical-css.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("findPhysicalCss on CSS", () => {
  it.each([
    "margin-left: 4px;",
    "margin-right: 4px;",
    "padding-left: 4px;",
    "padding-right: 4px;",
    "border-left: 1px solid;",
    "border-right-width: 1px;",
    "border-left-color: red;",
    "border-top-left-radius: 4px;",
    "border-bottom-right-radius: 4px;",
    "scroll-margin-left: 4px;",
    "left: 0;",
    "right: 0;",
    "text-align: left;",
    "text-align: right;",
    "float: left;",
    "clear: right;",
  ])("flags %s", (declaration) => {
    const problems = findPhysicalCss(`.x {\n  ${declaration}\n}\n`, "css");
    expect(problems).toHaveLength(1);
    expect(problems[0]?.line).toBe(2);
  });

  it("flags declarations on one line, each with its line", () => {
    const problems = findPhysicalCss(".a { color: red; margin-left: 0 }\n.b{right:0}", "css");
    expect(problems.map((p) => [p.line, p.found])).toEqual([
      [1, "margin-left"],
      [2, "right"],
    ]);
  });

  it.each([
    "margin-inline-start: 4px;",
    "padding-inline: 4px;",
    "border-inline-end: 1px solid;",
    "border-start-start-radius: 4px;",
    "inset-inline-start: 0;",
    "text-align: start;",
    "float: inline-end;",
    "margin-block: 0 8px;",
    "top: 0;",
    "border-top: 1px solid;",
    "scrollbar-gutter: stable;",
  ])("allows %s", (declaration) => {
    expect(findPhysicalCss(`.x {\n  ${declaration}\n}\n`, "css")).toEqual([]);
  });

  it("ignores comments and selectors", () => {
    const css = "/* never margin-left: 0; */\n.left:hover, .right { color: red; }\n";
    expect(findPhysicalCss(css, "css")).toEqual([]);
  });
});

describe("findPhysicalCss on inline styles", () => {
  it.each([
    "marginLeft: 4",
    "paddingRight: 4",
    "borderLeftWidth: 1",
    "borderTopRightRadius: 4",
    'textAlign: "right"',
    "float: 'left'",
  ])("flags %s", (style) => {
    expect(findPhysicalCss(`<div style={{ ${style} }} />`, "ts")).toHaveLength(1);
  });

  it.each([
    "marginInlineStart: 4",
    'textAlign: "start"',
    "const left = 1;",
    "// marginLeft: 4",
    "{ left: 1, right: 2 }",
  ])("allows %s", (code) => {
    expect(findPhysicalCss(code, "ts")).toEqual([]);
  });
});

/** Every stylesheet and component of the UI, skipping build output and dependencies. */
function uiFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) {
      return ["node_modules", "dist", "out", "build"].includes(e.name) ? [] : uiFiles(path);
    }
    return /\.(css|tsx?|html)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [path] : [];
  });
}

describe("the UI", () => {
  const files = uiFiles(join(root, "packages", "ui"));

  it("finds the UI's stylesheets", () => {
    expect(files.map((f) => relative(root, f).replaceAll("\\", "/"))).toContain(
      "packages/ui/src/styles.css",
    );
  });

  it("uses logical CSS properties only", () => {
    const problems = files.flatMap((file) => {
      const kind = file.endsWith(".css") || file.endsWith(".html") ? "css" : "ts";
      return findPhysicalCss(readFileSync(file, "utf8"), kind).map(
        (p) => `${relative(root, file).replaceAll("\\", "/")}:${p.line}: ${p.found} (use ${p.use})`,
      );
    });
    expect(problems).toEqual([]);
  });
});
