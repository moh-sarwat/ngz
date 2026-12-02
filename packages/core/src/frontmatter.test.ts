import { describe, expect, it } from "vitest";
import { normaliseText, splitFrontmatter } from "./frontmatter.js";

describe("splitFrontmatter", () => {
  it("splits frontmatter from body", () => {
    expect(splitFrontmatter("---\nv: 1\n---\nHello\n")).toEqual({ yaml: "v: 1", body: "Hello\n" });
  });

  it("accepts CRLF line endings and a BOM (§2)", () => {
    expect(splitFrontmatter("﻿---\r\nv: 1\r\nid: x\r\n---\r\nLine 1\r\nLine 2\r\n")).toEqual({
      yaml: "v: 1\nid: x",
      body: "Line 1\nLine 2\n",
    });
  });

  it("keeps an Arabic body exactly", () => {
    const body = "المزوّد يطلب مراجعة المخاطر قبل الإطلاق. @sara\n\n- بند ١\n";
    expect(splitFrontmatter(`---\nv: 1\n---\n${body}`)?.body).toBe(body);
  });

  it("accepts an empty frontmatter block and an empty body", () => {
    expect(splitFrontmatter("---\n---\n")).toEqual({ yaml: "", body: "" });
    expect(splitFrontmatter("---\nv: 1\n---")).toEqual({ yaml: "v: 1", body: "" });
  });

  it("tolerates trailing spaces on the delimiter lines", () => {
    expect(splitFrontmatter("--- \nv: 1\n---  \nBody")).toEqual({ yaml: "v: 1", body: "Body" });
  });

  it("ends at the first closing delimiter; later --- lines belong to the body", () => {
    expect(splitFrontmatter("---\nv: 1\n---\nabove\n---\nbelow")?.body).toBe("above\n---\nbelow");
  });

  it.each([
    ["no frontmatter", "Just a note\n"],
    ["frontmatter not on the first line", "\n---\nv: 1\n---\n"],
    ["no closing delimiter", "---\nv: 1\nbody\n"],
    ["empty file", ""],
    ["a longer dash line", "----\nv: 1\n----\n"],
  ])("returns null for %s", (_label, text) => {
    expect(splitFrontmatter(text)).toBeNull();
  });
});

describe("normaliseText", () => {
  it("removes only a leading BOM and converts CRLF", () => {
    expect(normaliseText("﻿a\r\nb﻿\n")).toBe("a\nb﻿\n");
  });
});
