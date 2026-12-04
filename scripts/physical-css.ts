// Finds physical CSS (margin-left, text-align: right, ...) in the UI's stylesheets and inline
// styles. The UI mirrors in Arabic only if it uses logical properties (margin-inline-start,
// text-align: start, ...): CLAUDE.md hard rule 7.

export interface PhysicalCssProblem {
  line: number;
  found: string;
  use: string;
}

/** A physical property, matched as a whole property name, and what to write instead. */
const cssProperties: [RegExp, string][] = [
  [
    /^(margin|padding|scroll-margin|scroll-padding)-(left|right)$/,
    "margin-inline-start / -end and friends",
  ],
  [/^border-(left|right)(-(width|style|color))?$/, "border-inline-start / -end"],
  [/^border-(top|bottom)-(left|right)-radius$/, "border-start-start-radius and friends"],
  [/^(left|right)$/, "inset-inline-start / -end"],
];

/** Properties whose physical values have a logical form. */
const cssValues: [RegExp, RegExp, string][] = [
  [/^(text-align|text-align-last)$/, /^(left|right)\b/, "start / end"],
  [/^(float|clear)$/, /^(left|right)\b/, "inline-start / inline-end"],
];

/** The same properties as React inline-style keys. */
const styleKeys: [RegExp, string][] = [
  [
    /\b(margin|padding|scrollMargin|scrollPadding)(Left|Right)\s*:/,
    "marginInlineStart / End and friends",
  ],
  [/\bborder(Left|Right)(Width|Style|Color)?\s*:/, "borderInlineStart / End"],
  [/\bborder(Top|Bottom)(Left|Right)Radius\s*:/, "borderStartStartRadius and friends"],
  [/\b(textAlign|textAlignLast|float|clear)\s*:\s*["'](left|right)["']/, "start / end"],
];

/** Blank out comments, keeping line breaks so line numbers stay right. */
function withoutComments(text: string, kind: "css" | "ts"): string {
  const blank = (s: string) => s.replace(/[^\n]/g, " ");
  const out = text.replace(/\/\*[\s\S]*?\*\//g, blank);
  return kind === "ts"
    ? out.replace(/(^|[^:"'`])\/\/[^\n]*/g, (m, p: string) => p + blank(m.slice(p.length)))
    : out;
}

export function findPhysicalCss(text: string, kind: "css" | "ts"): PhysicalCssProblem[] {
  const problems: PhysicalCssProblem[] = [];
  const lines = withoutComments(text, kind).split("\n");
  lines.forEach((content, i) => {
    const line = i + 1;
    if (kind === "ts") {
      for (const [pattern, use] of styleKeys) {
        const m = pattern.exec(content);
        if (m !== null) problems.push({ line, found: m[0].trim(), use });
      }
      return;
    }
    for (const m of content.matchAll(/(?:^|[{;\s])([a-z-]+)\s*:\s*([^;{}]*)/g)) {
      const property = m[1] ?? "";
      const value = (m[2] ?? "").trim();
      for (const [pattern, use] of cssProperties) {
        if (pattern.test(property)) problems.push({ line, found: property, use });
      }
      for (const [names, values, use] of cssValues) {
        if (names.test(property) && values.test(value)) {
          problems.push({ line, found: `${property}: ${value}`, use });
        }
      }
    }
  });
  return problems;
}
