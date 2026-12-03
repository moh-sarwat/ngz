import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { contentType, resolveAppFile } from "./app-protocol.js";

const root = resolve("/ngz/out/renderer");

describe("resolveAppFile", () => {
  it("serves index.html for the root", () => {
    expect(resolveAppFile(root, "ngz-app://app/")).toBe(join(root, "index.html"));
    expect(resolveAppFile(root, "ngz-app://app/index.html")).toBe(join(root, "index.html"));
  });

  it("serves files below the UI folder", () => {
    expect(resolveAppFile(root, "ngz-app://app/assets/index-abc.js")).toBe(
      join(root, "assets", "index-abc.js"),
    );
    expect(resolveAppFile(root, "ngz-app://app/assets/font%20name.woff2")).toBe(
      join(root, "assets", "font name.woff2"),
    );
  });

  it("ignores the query and fragment", () => {
    expect(resolveAppFile(root, "ngz-app://app/index.html?x=1#/p")).toBe(join(root, "index.html"));
  });

  it("never leaves the UI folder", () => {
    // The URL parser drops ../ (plain or as %2e%2e) before the path is resolved.
    expect(resolveAppFile(root, "ngz-app://app/../../etc/passwd.html")).toBe(
      join(root, "etc", "passwd.html"),
    );
    expect(resolveAppFile(root, "ngz-app://app/%2e%2e/%2e%2e/secret.js")).toBe(
      join(root, "secret.js"),
    );
    // Encoded slashes survive the parser, so the decoded path is checked against the folder.
    for (const url of [
      "ngz-app://app/..%2f..%2fsecret.js",
      "ngz-app://app/..%5c..%5csecret.js",
      "ngz-app://app/assets/%00.js",
      "ngz-app://app/%E0%A4%A.js",
    ]) {
      expect(resolveAppFile(root, url), url).toBeUndefined();
    }
  });

  it("serves only its own scheme and host", () => {
    expect(resolveAppFile(root, "file:///ngz/out/renderer/index.html")).toBeUndefined();
    expect(resolveAppFile(root, "ngz-app://other/index.html")).toBeUndefined();
    expect(resolveAppFile(root, "https://app/index.html")).toBeUndefined();
    expect(resolveAppFile(root, "not a url")).toBeUndefined();
  });

  it("refuses file types the UI does not have", () => {
    expect(resolveAppFile(root, "ngz-app://app/ngz.yaml")).toBeUndefined();
    expect(resolveAppFile(root, "ngz-app://app/notes.md")).toBeUndefined();
    expect(resolveAppFile(root, "ngz-app://app/assets")).toBeUndefined();
  });
});

describe("contentType", () => {
  it("names the type of each UI file", () => {
    expect(contentType("index.html")).toBe("text/html; charset=utf-8");
    expect(contentType("a.JS")).toBe("text/javascript; charset=utf-8");
    expect(contentType("f.woff2")).toBe("font/woff2");
    expect(contentType("x.exe")).toBeUndefined();
  });
});
